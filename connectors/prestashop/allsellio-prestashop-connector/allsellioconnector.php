<?php
if (!defined('_PS_VERSION_')) { exit; }

class AllsellioConnector extends Module
{
    const API_URL = 'ALLSELLIO_API_URL';
    const STORE_ID = 'ALLSELLIO_STORE_ID';
    const API_TOKEN = 'ALLSELLIO_API_TOKEN';
    const CATALOG_HASH = 'ALLSELLIO_CATALOG_HASH';
    const LAST_ERROR = 'ALLSELLIO_LAST_ERROR';
    const VERIFIED_AT = 'ALLSELLIO_VERIFIED_AT';
    private $deliveryScheduled = false;
    private $requestTimeout = 15;

    public function __construct()
    {
        $this->name = 'allsellioconnector';
        $this->tab = 'administration';
        $this->version = '1.1.7';
        $this->author = 'Allsellio';
        $this->need_instance = 0;
        $this->bootstrap = true;
        $this->ps_versions_compliancy = array('min' => '8.0.1', 'max' => '8.99.99');
        parent::__construct();
        $this->displayName = $this->l('Allsellio Connector');
        $this->description = $this->l('Łączy produkty i zamówienia PrestaShop z Allsellio.');
    }

    public function install()
    {
        return parent::install() && $this->installOrderQueue();
    }

    public function installOrderQueue()
    {
        return Db::getInstance()->execute('CREATE TABLE IF NOT EXISTS `' . _DB_PREFIX_ . 'allsellio_outbox` (
            `event_id` CHAR(36) NOT NULL PRIMARY KEY,
            `id_shop` INT UNSIGNED NOT NULL,
            `store_id` VARCHAR(191) NOT NULL,
            `payload` MEDIUMTEXT NOT NULL,
            `attempts` INT UNSIGNED NOT NULL DEFAULT 0,
            `failed` TINYINT NOT NULL DEFAULT 0,
            `next_attempt` DATETIME NOT NULL,
            `last_error` VARCHAR(255) NOT NULL DEFAULT \'\',
            KEY `due` (`id_shop`, `failed`, `next_attempt`)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4')
            && $this->registerHook('actionValidateOrder')
            && $this->registerHook('actionOrderStatusPostUpdate')
            && $this->registerHook('actionUpdateQuantity')
            && $this->registerHook('actionFrontControllerInitAfter')
            && $this->registerHook('actionAdminControllerInitAfter');
    }

    public function uninstall()
    {
        foreach (array(self::API_URL, self::STORE_ID, self::API_TOKEN, self::CATALOG_HASH, self::LAST_ERROR, self::VERIFIED_AT) as $key) { Configuration::deleteByName($key); }
        return parent::uninstall();
    }

    private static function cryptKey()
    {
        return hash('sha256', (defined('_COOKIE_KEY_') ? _COOKIE_KEY_ : __FILE__), true);
    }

    public static function encryptSecret($value)
    {
        if (!$value || !function_exists('openssl_encrypt')) { return $value; }
        $iv = random_bytes(12); $tag = '';
        $cipher = openssl_encrypt($value, 'aes-256-gcm', self::cryptKey(), OPENSSL_RAW_DATA, $iv, $tag);
        return 'gcm:' . base64_encode($iv . $tag . $cipher);
    }

    public static function decryptSecret($value)
    {
        if (!$value || strpos($value, 'gcm:') !== 0 || !function_exists('openssl_decrypt')) { return $value; }
        $raw = base64_decode(substr($value, 4), true);
        if ($raw === false || strlen($raw) < 29) { return ''; }
        return (string) openssl_decrypt(substr($raw, 28), 'aes-256-gcm', self::cryptKey(), OPENSSL_RAW_DATA, substr($raw, 0, 12), substr($raw, 12, 16));
    }

    public static function apiToken() { return self::decryptSecret((string) Configuration::get(self::API_TOKEN)); }
    public static function catalogAllowed($token) { $hash = (string) Configuration::get(self::CATALOG_HASH); return $token && $hash && hash_equals($hash, hash('sha256', $token)); }

    protected function apiRequest($method, $path, $payload = null, $eventId = null)
    {
        $base = rtrim((string) Configuration::get(self::API_URL), '/');
        $storeId = (string) Configuration::get(self::STORE_ID); $token = self::apiToken();
        if (!$base || !$storeId || !$token || !filter_var($base, FILTER_VALIDATE_URL) || stripos($base, 'https://') !== 0) { return array('ok' => false, 'error' => 'Uzupełnij poprawny adres HTTPS, ID sklepu i token API.'); }
        $headers = array('Authorization: Bearer ' . $token, 'X-Sellio-Store-Id: ' . $storeId, 'Accept: application/json');
        if ($eventId) { $headers[] = 'Idempotency-Key: ' . $eventId; }
        if ($payload !== null) { $headers[] = 'Content-Type: application/json'; }
        $ch = curl_init($base . $path);
        curl_setopt_array($ch, array(CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => $this->requestTimeout, CURLOPT_FOLLOWLOCATION => false, CURLOPT_SSL_VERIFYPEER => true));
        if ($payload !== null) { curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload)); }
        $body = curl_exec($ch); $error = curl_error($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
        return array('ok' => !$error && $code >= 200 && $code < 300, 'code' => $code, 'body' => json_decode((string) $body, true), 'error' => $error ?: ('HTTP ' . $code));
    }

    private function uuid()
    {
        $data = random_bytes(16); $data[6] = chr((ord($data[6]) & 0x0f) | 0x40); $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }

    public function orderData(Order $order)
    {
        $customer = new Customer($order->id_customer); $address = new Address($order->id_address_delivery); $currency = new Currency($order->id_currency);
        $items = array(); foreach ($order->getProducts() as $row) { $items[] = array('product_id' => (string) $row['product_id'], 'variation_id' => !empty($row['product_attribute_id']) ? (string) $row['product_attribute_id'] : null, 'name' => $row['product_name'], 'sku' => $row['product_reference'] ?: null, 'quantity' => (int) $row['product_quantity'], 'total' => number_format((float) $row['total_price_tax_incl'], 2, '.', '')); }
        return array('id' => (string) $order->id, 'status' => (string) $order->getCurrentState(), 'status_name' => $order->getCurrentStateFull(Context::getContext()->language->id)['name'] ?? '', 'currency' => $currency->iso_code, 'total' => number_format((float) $order->total_paid_tax_incl, 2, '.', ''), 'created_at' => date(DATE_ATOM, strtotime($order->date_add)), 'modified_at' => date(DATE_ATOM, strtotime($order->date_upd)), 'customer' => array('email' => $customer->email, 'first_name' => $customer->firstname, 'last_name' => $customer->lastname), 'shipping' => array('first_name' => $address->firstname, 'last_name' => $address->lastname, 'address_1' => $address->address1, 'address_2' => $address->address2, 'postcode' => $address->postcode, 'city' => $address->city, 'phone' => $address->phone_mobile ?: $address->phone), 'items' => $items);
    }

    public function queueOrder($orderId, $type = 'order.snapshot')
    {
        $order = new Order((int) $orderId);
        if (!Validate::isLoadedObject($order) || (int) $order->id_shop !== (int) $this->context->shop->id) { throw new RuntimeException('Nie znaleziono zamówienia w wybranym sklepie.'); }
        if (!Configuration::get(self::STORE_ID) || !self::apiToken()) { throw new RuntimeException('Najpierw skonfiguruj ID sklepu i token API.'); }
        $eventId = $this->uuid(); $payload = array('event_id' => $eventId, 'event_type' => $type, 'store_id' => (string) Configuration::get(self::STORE_ID), 'occurred_at' => gmdate('c'), 'data' => $this->orderData($order));
        $json = json_encode($payload);
        if ($json === false) { throw new RuntimeException('Nie można zakodować danych zamówienia.'); }
        if (!Db::getInstance()->insert('allsellio_outbox', array('event_id' => pSQL($eventId), 'id_shop' => (int) $order->id_shop, 'store_id' => pSQL($payload['store_id']), 'payload' => pSQL($json, true), 'next_attempt' => gmdate('Y-m-d H:i:s')))) {
            throw new RuntimeException('Nie udało się zapisać zamówienia w kolejce Sellnexo.');
        }
        return $eventId;
    }

    private function queueProductStockEvent($productId, $attributeId = 0)
    {
        $product = $this->productData((int) $productId, (int) $attributeId);
        if (!$product || !Configuration::get(self::STORE_ID) || !self::apiToken()) { throw new RuntimeException('Nie można odczytać produktu lub konfiguracji Sellnexo.'); }
        $eventId = $this->uuid();
        $payload = array('event_id' => $eventId, 'event_type' => 'product.stock_changed', 'store_id' => (string) Configuration::get(self::STORE_ID), 'occurred_at' => gmdate('c'), 'data' => $product);
        $json = json_encode($payload);
        if ($json === false || !Db::getInstance()->insert('allsellio_outbox', array('event_id' => pSQL($eventId), 'id_shop' => (int) $this->context->shop->id, 'store_id' => pSQL($payload['store_id']), 'payload' => pSQL($json, true), 'next_attempt' => gmdate('Y-m-d H:i:s')))) {
            throw new RuntimeException('Nie udało się dodać zmiany stanu do kolejki Sellnexo.');
        }
    }

    public function hookActionUpdateQuantity($params)
    {
        if (empty($params['id_product'])) { return; }
        try { $this->queueProductStockEvent($params['id_product'], $params['id_product_attribute'] ?? 0); $this->scheduleOrderDelivery(); }
        catch (Throwable $e) { Configuration::updateValue(self::LAST_ERROR, $e->getMessage()); PrestaShopLogger::addLog('Sellnexo: product stock queue failed for product ' . (int) $params['id_product'], 3); }
    }

    private function captureOrder($orderId, $type)
    {
        // Only a local durable write: a remote outage must not interrupt checkout.
        try { $this->queueOrder($orderId, $type); $this->scheduleOrderDelivery(); }
        catch (Throwable $e) {
            Configuration::updateValue(self::LAST_ERROR, $e->getMessage());
            PrestaShopLogger::addLog('Sellnexo: order queue failed for order ' . (int) $orderId, 3);
        }
    }

    public function hookActionValidateOrder($params) { if (isset($params['order']->id)) { $this->captureOrder($params['order']->id, 'order.created'); } }
    public function hookActionOrderStatusPostUpdate($params) { if (!empty($params['id_order'])) { $this->captureOrder($params['id_order'], 'order.updated'); } }

    public function hookActionFrontControllerInitAfter() { $this->scheduleOrderDelivery(); }
    public function hookActionAdminControllerInitAfter() { $this->scheduleOrderDelivery(); }

    protected function onShutdown($callback) { register_shutdown_function($callback); }

    public function scheduleOrderDelivery()
    {
        if ($this->deliveryScheduled || !Configuration::get(self::STORE_ID) || !self::apiToken() || !(int) $this->context->shop->id) { return; }
        $this->deliveryScheduled = true;
        $shop = (int) $this->context->shop->id;
        $this->onShutdown(function () use ($shop) {
            // Do not deliver under a different shop context changed by another module.
            if ((int) $this->context->shop->id !== $shop) { return; }
            if (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
            $this->requestTimeout = 5;
            try { $this->processOrderQueue(); }
            catch (Throwable $e) { PrestaShopLogger::addLog('Sellnexo: automatic order delivery failed; queued events retained.', 3); }
            finally { $this->requestTimeout = 15; }
        });
    }

    public function processOrderQueue()
    {
        $db = Db::getInstance(); $shop = (int) $this->context->shop->id;
        $table = '`' . _DB_PREFIX_ . 'allsellio_outbox`';
        $lock = pSQL('sellnexo_' . substr(hash('sha256', _DB_PREFIX_ . $shop), 0, 40));
        if (!(int) $db->getValue("SELECT GET_LOCK('" . $lock . "', 0)", false)) { return array('busy' => true, 'sent' => 0); }
        $sent = 0;
        try {
            $rows = $db->executeS('SELECT * FROM ' . $table . ' WHERE id_shop = ' . $shop . ' AND failed = 0 AND next_attempt <= UTC_TIMESTAMP() ORDER BY next_attempt, event_id LIMIT 3', true, false);
            if ($rows === false) { throw new RuntimeException('Nie można odczytać kolejki.'); }
            foreach ($rows as $row) {
                $payload = json_decode($row['payload'], true);
                $result = array('ok' => false, 'code' => 409, 'error' => 'Zmieniono ID sklepu. Przywróć konfigurację przed ponowieniem.');
                if ($row['store_id'] === (string) Configuration::get(self::STORE_ID)) {
                    try { $result = $this->apiRequest('POST', '/v1/connector/events', $payload, $row['event_id']); }
                    catch (Throwable $e) { $result = array('ok' => false, 'code' => 0, 'error' => 'Błąd połączenia z API.'); }
                }
                $where = "event_id = '" . pSQL($row['event_id']) . "' AND id_shop = " . $shop;
                // A 2xx page/proxy response is not proof of durable ingestion.
                if ($result['ok'] && !empty($result['body']['accepted']) && ($result['body']['event_id'] ?? '') === $row['event_id']) {
                    if (!$db->delete('allsellio_outbox', $where)) { throw new RuntimeException('Nie można potwierdzić wysyłki w kolejce.'); }
                    $sent++;
                } else {
                    $code = (int) ($result['code'] ?? 0);
                    $permanent = $code >= 400 && $code < 500 && !in_array($code, array(408, 429));
                    $attempts = (int) $row['attempts'] + 1;
                    $delay = min(3600, 30 * pow(2, min($attempts, 7)));
                    $error = $result['ok'] ? 'API nie potwierdziło przyjęcia zdarzenia.' : $result['error'];
                    if (!$db->update('allsellio_outbox', array('attempts' => $attempts, 'failed' => (int) $permanent, 'next_attempt' => gmdate('Y-m-d H:i:s', time() + $delay), 'last_error' => pSQL(substr($error, 0, 255))), $where)) { throw new RuntimeException('Nie można zapisać próby wysyłki.'); }
                }
            }
        } finally { $db->getValue("SELECT RELEASE_LOCK('" . $lock . "')", false); }
        return array('sent' => $sent, 'pending' => (int) $db->getValue('SELECT COUNT(*) FROM ' . $table . ' WHERE id_shop = ' . $shop));
    }
    public function hookActionProductSave() { /* Katalog jest pobierany przez zabezpieczony endpoint modułu. */ }

    private function rotateCatalogToken()
    {
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='); Configuration::updateValue(self::CATALOG_HASH, hash('sha256', $token)); return $token;
    }

    public function getContent()
    {
        $this->scheduleOrderDelivery();
        $html = '';
        if (Tools::isSubmit('queueAllsellioOrder') || Tools::isSubmit('sendAllsellioOrders') || Tools::isSubmit('retryAllsellioOrders')) {
            try {
                if (Tools::isSubmit('queueAllsellioOrder')) { $this->queueOrder((int) Tools::getValue('order_id')); }
                if (Tools::isSubmit('retryAllsellioOrders')) { if (!Db::getInstance()->update('allsellio_outbox', array('failed' => 0, 'next_attempt' => gmdate('Y-m-d H:i:s')), 'id_shop = ' . (int) $this->context->shop->id)) { throw new RuntimeException('Nie można wznowić kolejki.'); } }
                $result = $this->processOrderQueue();
                $html .= $this->displayConfirmation('Wysłano: ' . $result['sent'] . '.');
            } catch (Throwable $e) { $html .= $this->displayError(Tools::safeOutput($e->getMessage())); }
        }
        if (Tools::isSubmit('submitAllsellio')) {
            $url = rtrim(trim((string) Tools::getValue('api_url')), '/'); $store = trim((string) Tools::getValue('store_id')); $token = trim((string) Tools::getValue('api_token'));
            if (!$url || stripos($url, 'https://') !== 0 || !$store) { $html .= $this->displayError($this->l('Podaj adres Allsellio HTTPS oraz ID sklepu.')); }
            else { Configuration::updateValue(self::API_URL, $url); Configuration::updateValue(self::STORE_ID, $store); if ($token) { Configuration::updateValue(self::API_TOKEN, self::encryptSecret($token)); } $html .= $this->displayConfirmation($this->l('Ustawienia zapisano.')); }
        }
        if (Tools::isSubmit('checkAllsellio')) { $result = $this->apiRequest('GET', '/v1/connector/connection'); if ($result['ok'] && ($result['body']['service'] ?? '') === 'sellio') { Configuration::updateValue(self::VERIFIED_AT, gmdate('c')); $html .= $this->displayConfirmation($this->l('Połączenie działa poprawnie.')); } else { $html .= $this->displayError($this->l('Nie udało się potwierdzić połączenia: ') . $result['error']); } }
        $newToken = ''; if (Tools::isSubmit('rotateCatalog')) { $newToken = $this->rotateCatalogToken(); $html .= $this->displayWarning($this->l('Skopiuj token katalogu teraz - później nie będzie ponownie widoczny: ') . $newToken); }
        $apiUrl = Tools::safeOutput((string) Configuration::get(self::API_URL)); $storeId = Tools::safeOutput((string) Configuration::get(self::STORE_ID)); $endpoint = $this->context->link->getModuleLink($this->name, 'api', array(), true);
        $html .= '<div class="panel"><h3>Allsellio Connector</h3><p>Import produktów uruchom w Sellnexo: Produkty → Import/Eksport. Wybierz wszystkie produkty albo wybrane kategorie. Podkategorie zaznacz osobno. Moduł nie zmienia produktów w sklepie podczas importu.</p><p>Moduł dla PrestaShop 8.0.1. Endpoint katalogu: <code>' . Tools::safeOutput($endpoint) . '</code></p><form method="post"><div class="form-group"><label>Adres API Allsellio</label><input class="form-control" type="url" name="api_url" value="' . $apiUrl . '" placeholder="https://app.sellnexo.pl"></div><div class="form-group"><label>ID sklepu</label><input class="form-control" name="store_id" value="' . $storeId . '"></div><div class="form-group"><label>Token API</label><input class="form-control" type="password" name="api_token" autocomplete="new-password" placeholder="Pozostaw puste, aby zachować obecny"></div><button class="btn btn-primary" name="submitAllsellio">Zapisz ustawienia</button> <button class="btn btn-default" name="checkAllsellio">Sprawdź połączenie</button> <button class="btn btn-default" name="rotateCatalog">Wygeneruj/rotuj token katalogu</button></form><hr><p>Ostatnia weryfikacja: <strong>' . Tools::safeOutput((string) Configuration::get(self::VERIFIED_AT) ?: '-') . '</strong></p></div>';
        return $html;
    }
}
