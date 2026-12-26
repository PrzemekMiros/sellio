<?php
// Execute production queue code against SQLite with small PrestaShop adapters.
// MySQL DDL/locking and the full checkout lifecycle still require a staging shop.
define('_PS_VERSION_', '8.0.1');
define('_DB_PREFIX_', 'ps_');
function pSQL($value, $html = false) { return str_replace("'", "''", (string) $value); }
function check($condition, $message) { if (!$condition) { throw new RuntimeException($message); } }
class Configuration {
    public static $values = array('ALLSELLIO_STORE_ID' => 'ps-one', 'ALLSELLIO_API_TOKEN' => 'test-only');
    public static function get($key) { return self::$values[$key] ?? ''; }
    public static function updateValue($key, $value) { self::$values[$key] = $value; }
}
class Module {
    public $context; public $hooks = array();
    public function __construct() { $this->context = (object) array('shop' => (object) array('id' => 1)); }
    public function l($s) { return $s; }
    public function registerHook($name) { $this->hooks[] = $name; return true; }
}
class Order {
    public $id; public $id_shop = 1;
    public function __construct($id) { $this->id = $id; if ($id === 999) { $this->id_shop = 2; } }
}
class Validate { public static function isLoadedObject($object) { return $object->id > 0; } }
class PrestaShopLogger { public static $errors = 0; public static function addLog($s, $level) { self::$errors++; } }
class Db {
    public static $instance; public $pdo; public $busy = false; public $insertFails = false; public $lockReleased = 0;
    public function __construct() {
        $this->pdo = new PDO('sqlite::memory:');
        $this->pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
        $this->pdo->sqliteCreateFunction('UTC_TIMESTAMP', function () { return gmdate('Y-m-d H:i:s'); });
        $this->pdo->exec('CREATE TABLE ps_allsellio_outbox (event_id TEXT PRIMARY KEY, id_shop INTEGER, store_id TEXT, payload TEXT, attempts INTEGER DEFAULT 0, failed INTEGER DEFAULT 0, next_attempt TEXT, last_error TEXT DEFAULT \'\')');
    }
    public static function getInstance() { return self::$instance ?? (self::$instance = new self()); }
    public function execute($sql) { check(strpos($sql, 'CREATE TABLE IF NOT EXISTS') === 0, 'unexpected DDL'); return true; }
    public function executeS($sql, $array = true, $cache = true) { return $this->pdo->query($sql)->fetchAll(PDO::FETCH_ASSOC); }
    public function getValue($sql, $cache = true) {
        if (strpos($sql, 'GET_LOCK') !== false) { check(!$cache, 'locks must bypass cache'); return !$this->busy; }
        if (strpos($sql, 'RELEASE_LOCK') !== false) { check(!$cache, 'release must bypass cache'); $this->lockReleased++; return 1; }
        return $this->pdo->query($sql)->fetchColumn();
    }
    public function insert($table, $values) {
        if ($this->insertFails) { return false; }
        return $this->pdo->exec('INSERT INTO ' . _DB_PREFIX_ . $table . ' (' . implode(',', array_keys($values)) . ") VALUES ('" . implode("','", $values) . "')") !== false;
    }
    public function update($table, $values, $where) {
        $set = array(); foreach ($values as $key => $value) { $set[] = $key . " = '" . $value . "'"; }
        return $this->pdo->exec('UPDATE ' . _DB_PREFIX_ . $table . ' SET ' . implode(',', $set) . ' WHERE ' . $where) !== false;
    }
    public function delete($table, $where) { return $this->pdo->exec('DELETE FROM ' . _DB_PREFIX_ . $table . ' WHERE ' . $where) !== false; }
    public function due() { $this->pdo->exec("UPDATE ps_allsellio_outbox SET next_attempt = '2000-01-01 00:00:00'"); }
    public function row() { return $this->executeS('SELECT * FROM ps_allsellio_outbox')[0] ?? null; }
    public function clear() { $this->pdo->exec('DELETE FROM ps_allsellio_outbox'); }
}
require __DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/allsellioconnector.php';
require __DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/upgrade/upgrade-1.1.4.php';
class TestConnector extends AllsellioConnector {
    public $callbacks = array();
    protected function onShutdown($callback) { $this->callbacks[] = $callback; }
    public $calls = array(); public $code = 503; public $ack = true; public $throw = false; public $total = '10.00';
    public function orderData(Order $order) { return array('id' => (string) $order->id, 'name' => "O'Brien <test>", 'total' => $this->total); }
    protected function apiRequest($method, $path, $payload = null, $id = null) {
        $this->calls[] = array($payload, $id);
        if ($this->throw) { throw new RuntimeException('timeout'); }
        return array('ok' => $this->code === 202, 'code' => $this->code, 'error' => 'HTTP ' . $this->code, 'body' => array('accepted' => $this->ack, 'event_id' => $id));
    }
}
$module = new TestConnector(); $db = Db::getInstance();
check(upgrade_module_1_1_4($module), 'upgrade failed');
check($module->hooks === array('actionValidateOrder', 'actionOrderStatusPostUpdate', 'actionUpdateQuantity', 'actionFrontControllerInitAfter', 'actionAdminControllerInitAfter'), 'upgrade hooks');
require __DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/upgrade/upgrade-1.1.7.php';
$stockUpgrade = new TestConnector();
$stockUpgrade->hooks = array('actionValidateOrder', 'actionOrderStatusPostUpdate', 'actionFrontControllerInitAfter', 'actionAdminControllerInitAfter');
check(upgrade_module_1_1_7($stockUpgrade), 'upgrade 1.1.7 failed');
check($stockUpgrade->hooks === array('actionValidateOrder', 'actionOrderStatusPostUpdate', 'actionFrontControllerInitAfter', 'actionAdminControllerInitAfter', 'actionUpdateQuantity'), 'upgrade 1.1.7 must add stock hook and preserve order hooks');
$module->hookActionValidateOrder(array('order' => new Order(123)));
check(count($module->calls) === 0 && $db->row(), 'checkout must queue without HTTP');
$original = $db->row(); $module->processOrderQueue();
check($db->row()['attempts'] === 1 && !$db->row()['failed'], '503 must persist and retry');
$count = count($module->calls); $module->processOrderQueue();
check(count($module->calls) === $count, 'backoff must be respected');
$module->total = '99.00'; $db->due(); $module->code = 202;
$module->processOrderQueue();
check($db->row() === null, 'acknowledged event must leave queue');
check($module->calls[0] === $module->calls[1], 'retry must use immutable payload and ID');
check($module->calls[1][0]['data']['name'] === "O'Brien <test>", 'JSON must round trip unchanged');
check($module->calls[1][1] === $original['event_id'], 'idempotency header must match persisted event');

$module->hookActionOrderStatusPostUpdate(array('id_order' => 123));
check(json_decode($db->row()['payload'], true)['event_type'] === 'order.updated', 'status hook must queue');
$module->code = 401; $module->processOrderQueue();
check((int) $db->row()['failed'] === 1, '401 must stop automatic retries');
$db->clear(); $module->queueOrder(123); $module->code = 429; $module->processOrderQueue();
check(!$db->row()['failed'], '429 must retry');
$db->due(); $module->code = 202; $module->ack = false; $module->processOrderQueue();
check($db->row() !== null, 'unacknowledged success must not lose event');
$db->due(); $module->throw = true; $module->processOrderQueue(); $module->throw = false;
check($db->row() !== null && $db->lockReleased >= 6, 'timeout must preserve queue and release lock');

$db->clear(); $module->queueOrder(123); $count = count($module->calls);
Configuration::$values['ALLSELLIO_STORE_ID'] = 'another-store'; $module->processOrderQueue();
check(count($module->calls) === $count && $db->row()['failed'], 'must not send old events to new store');
Configuration::$values['ALLSELLIO_STORE_ID'] = 'ps-one';
$db->clear(); $module->queueOrder(123); $module->context->shop->id = 2;
$module->processOrderQueue(); check(count($module->calls) === $count, 'worker must isolate shops');
$module->context->shop->id = 1; $db->busy = true;
check($module->processOrderQueue()['busy'] && count($module->calls) === $count, 'concurrent worker must not send');
$db->busy = false;
try { $module->queueOrder(999); throw new LogicException('cross-shop order accepted'); } catch (RuntimeException $e) { check(!($e instanceof LogicException), 'wrong shop'); }
$db->clear(); $db->insertFails = true;
$module->hookActionValidateOrder(array('order' => new Order(123)));
check(PrestaShopLogger::$errors === 1 && Configuration::get(AllsellioConnector::LAST_ERROR), 'local persistence failure must be observable without checkout exception');
$db->insertFails = false; $module->ack = true;
for ($i = 1; $i <= 4; $i++) { $module->queueOrder($i); }
check($module->processOrderQueue() === array('sent' => 3, 'pending' => 1), 'worker must bound batches');

$db->clear(); $auto = new TestConnector(); $auto->code = 202;
$auto->hookActionFrontControllerInitAfter();
$auto->hookActionValidateOrder(array('order' => new Order(123)));
$auto->hookActionOrderStatusPostUpdate(array('id_order' => 123));
check(count($auto->callbacks) === 1 && count($auto->calls) === 0, 'schedule once per request without sending during checkout');
$auto->callbacks[0]();
check(count($auto->calls) === 2 && $db->row() === null, 'shutdown must deliver new orders without cron');
$auto->queueOrder(123); $auto->code = 503;
$auto->callbacks[0](); check($db->row() !== null, 'automatic failure must retain event');
$db->due(); $nextRequest = new TestConnector(); $nextRequest->code = 202;
$nextRequest->hookActionAdminControllerInitAfter(); $nextRequest->callbacks[0]();
check($db->row() === null, 'next admin request must retry backlog without cron');
require __DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/upgrade/upgrade-1.1.5.php';
$nextRequest->queueOrder(123); $upgrade = new TestConnector(); $upgrade->code = 202;
check(upgrade_module_1_1_5($upgrade), 'upgrade 1.1.5 failed'); $upgrade->callbacks[0]();
check($db->row() === null, 'upgrade must drain existing queue');
$source = file_get_contents(__DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/allsellioconnector.php');
check(strpos($source, '<h3>Zamówienia Sellnexo</h3>') === false && strpos($source, 'Ustaw cron') === false, 'removed queue panel must stay removed');
echo "PrestaShop order queue: all checks passed\n";
