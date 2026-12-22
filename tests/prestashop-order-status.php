<?php
define('_PS_VERSION_', '8.2.4');
class Order {
    public static $state = 2;
    public $id = 30;
    public function __construct($id) { $this->id = $id; }
    public function getCurrentState() { return self::$state; }
    public static function cleanHistoryCache() {}
}
class Validate { public static function isLoadedObject($o) { return $o->id > 0; } }
class PrestaShopLogger { public static $logs = array(); public static function addLog($s, $level) { self::$logs[] = $s; } }
class OrderHistory {
    public static $mode = 'ok'; public static $changes = 0; public static $emails = 0;
    public $id_order;
    public function changeIdOrderState($state, $order) {
        self::$changes++;
        if (self::$mode === 'before') { throw new RuntimeException('stock failure'); }
        Order::$state = $state;
        if (self::$mode === 'after') { throw new RuntimeException('hook failure'); }
    }
    public function add() { return self::$mode !== 'history'; }
    public function sendEmail($order) {
        self::$emails++;
        if (self::$mode === 'email-throw') { throw new RuntimeException('mail transport failure'); }
        return self::$mode !== 'email-false';
    }
}
require __DIR__ . '/../connectors/prestashop/allsellio-prestashop-connector/order-status.php';
function check($condition, $message) { if (!$condition) { throw new RuntimeException($message); } }
foreach (array('ok', 'before', 'after', 'history', 'email-throw', 'email-false') as $mode) {
    Order::$state = 2; OrderHistory::$mode = $mode; OrderHistory::$changes = 0; OrderHistory::$emails = 0;
    try { $r = AllsellioOrderStatus::change(new Order(30), 6); check($mode !== 'before', 'unconfirmed transition must fail'); }
    catch (RuntimeException $e) { if ($mode !== 'before') { throw $e; } check(OrderHistory::$changes === 1, 'no replay on failure'); continue; }
    check($r['status'] === '6', 'must report persisted cancellation');
    check(isset($r['warning']) === ($mode !== 'ok'), 'partial effects must have warning');
    if (strpos($mode, 'email') === 0) { check(strpos($r['warning'], 'e-maila') !== false, 'mail failure must be distinguished'); }
    $changes = OrderHistory::$changes; $emails = OrderHistory::$emails;
    AllsellioOrderStatus::change(new Order(30), 6);
    check(OrderHistory::$changes === $changes && OrderHistory::$emails === $emails, 'same status must not repeat stock or email effects');
}
check(count(PrestaShopLogger::$logs) === 5, 'failures must remain diagnosable');
echo "PrestaShop order status: all checks passed\n";
