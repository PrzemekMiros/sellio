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

    public function __construct()
    {
        $this->name = 'allsellioconnector';
        $this->tab = 'administration';
        $this->version = '1.0.1';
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
        return parent::install()
            && $this->registerHook('actionValidateOrder')
            && $this->registerHook('actionOrderStatusPostUpdate')
            && $this->registerHook('actionProductSave');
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

    private function apiRequest($method, $path, $payload = null, $eventId = null)
    {
        $base = rtrim((string) Configuration::get(self::API_URL), '/');
        $storeId = (string) Configuration::get(self::STORE_ID); $token = self::apiToken();
        if (!$base || !$storeId || !$token || !filter_var($base, FILTER_VALIDATE_URL) || stripos($base, 'https://') !== 0) { return array('ok' => false, 'error' => 'Uzupełnij poprawny adres HTTPS, ID sklepu i token API.'); }
        $headers = array('Authorization: Bearer ' . $token, 'X-Sellio-Store-Id: ' . $storeId, 'Accept: application/json');
        if ($eventId) { $headers[] = 'Idempotency-Key: ' . $eventId; }
        if ($payload !== null) { $headers[] = 'Content-Type: application/json'; }
        $ch = curl_init($base . $path);
        curl_setopt_array($ch, array(CURLOPT_CUSTOMREQUEST => $method, CURLOPT_HTTPHEADER => $headers, CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 15, CURLOPT_FOLLOWLOCATION => false, CURLOPT_SSL_VERIFYPEER => true));
        if ($payload !== null) { curl_setopt($ch, CURLOPT_POSTFIELDS, json_encode($payload)); }
        $body = curl_exec($ch); $error = curl_error($ch); $code = (int) curl_getinfo($ch, CURLINFO_HTTP_CODE); curl_close($ch);
        return array('ok' => !$error && $code >= 200 && $code < 300, 'code' => $code, 'body' => json_decode((string) $body, true), 'error' => $error ?: ('HTTP ' . $code));
    }

    private function uuid()
    {
        $data = random_bytes(16); $data[6] = chr((ord($data[6]) & 0x0f) | 0x40); $data[8] = chr((ord($data[8]) & 0x3f) | 0x80);
        return vsprintf('%s%s-%s-%s-%s-%s%s%s', str_split(bin2hex($data), 4));
    }

    private function orderData(Order $order)
    {
        $customer = new Customer($order->id_customer); $address = new Address($order->id_address_delivery); $currency = new Currency($order->id_currency);
        $items = array(); foreach ($order->getProducts() as $row) { $items[] = array('product_id' => (string) $row['product_id'], 'variation_id' => !empty($row['product_attribute_id']) ? (string) $row['product_attribute_id'] : null, 'name' => $row['product_name'], 'sku' => $row['product_reference'] ?: null, 'quantity' => (int) $row['product_quantity'], 'total' => number_format((float) $row['total_price_tax_incl'], 2, '.', '')); }
        return array('id' => (string) $order->id, 'status' => (string) $order->getCurrentState(), 'status_name' => $order->getCurrentStateFull(Context::getContext()->language->id)['name'] ?? '', 'currency' => $currency->iso_code, 'total' => number_format((float) $order->total_paid_tax_incl, 2, '.', ''), 'created_at' => date(DATE_ATOM, strtotime($order->date_add)), 'modified_at' => date(DATE_ATOM, strtotime($order->date_upd)), 'customer' => array('email' => $customer->email, 'first_name' => $customer->firstname, 'last_name' => $customer->lastname), 'shipping' => array('first_name' => $address->firstname, 'last_name' => $address->lastname, 'address_1' => $address->address1, 'address_2' => $address->address2, 'postcode' => $address->postcode, 'city' => $address->city, 'phone' => $address->phone_mobile ?: $address->phone), 'items' => $items);
    }

    private function sendOrder($orderId, $type)
    {
        $order = new Order((int) $orderId); if (!Validate::isLoadedObject($order)) { return; }
        $eventId = $this->uuid(); $payload = array('event_id' => $eventId, 'event_type' => $type, 'store_id' => (string) Configuration::get(self::STORE_ID), 'occurred_at' => gmdate('c'), 'data' => $this->orderData($order));
        $result = $this->apiRequest('POST', '/v1/connector/events', $payload, $eventId);
        Configuration::updateValue(self::LAST_ERROR, $result['ok'] ? '' : $result['error']);
    }

    public function hookActionValidateOrder($params) { if (!empty($params['order'])) { $this->sendOrder($params['order']->id, 'order.created'); } }
    public function hookActionOrderStatusPostUpdate($params) { if (!empty($params['id_order'])) { $this->sendOrder($params['id_order'], 'order.updated'); } }
    public function hookActionProductSave() { /* Katalog jest pobierany przez zabezpieczony endpoint modułu. */ }

    private function rotateCatalogToken()
    {
        $token = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '='); Configuration::updateValue(self::CATALOG_HASH, hash('sha256', $token)); return $token;
    }

    public function getContent()
    {
        $html = '';
        if (Tools::isSubmit('submitAllsellio')) {
            $url = rtrim(trim((string) Tools::getValue('api_url')), '/'); $store = trim((string) Tools::getValue('store_id')); $token = trim((string) Tools::getValue('api_token'));
            if (!$url || stripos($url, 'https://') !== 0 || !$store) { $html .= $this->displayError($this->l('Podaj adres Allsellio HTTPS oraz ID sklepu.')); }
            else { Configuration::updateValue(self::API_URL, $url); Configuration::updateValue(self::STORE_ID, $store); if ($token) { Configuration::updateValue(self::API_TOKEN, self::encryptSecret($token)); } $html .= $this->displayConfirmation($this->l('Ustawienia zapisano.')); }
        }
        if (Tools::isSubmit('checkAllsellio')) { $result = $this->apiRequest('GET', '/v1/connector/connection'); if ($result['ok'] && ($result['body']['service'] ?? '') === 'sellio') { Configuration::updateValue(self::VERIFIED_AT, gmdate('c')); $html .= $this->displayConfirmation($this->l('Połączenie działa poprawnie.')); } else { $html .= $this->displayError($this->l('Nie udało się potwierdzić połączenia: ') . $result['error']); } }
        $newToken = ''; if (Tools::isSubmit('rotateCatalog')) { $newToken = $this->rotateCatalogToken(); $html .= $this->displayWarning($this->l('Skopiuj token katalogu teraz — później nie będzie ponownie widoczny: ') . $newToken); }
        $apiUrl = Tools::safeOutput((string) Configuration::get(self::API_URL)); $storeId = Tools::safeOutput((string) Configuration::get(self::STORE_ID)); $endpoint = $this->context->link->getModuleLink($this->name, 'api', array(), true);
        $html .= '<div class="panel"><h3>Allsellio Connector</h3><p>Moduł dla PrestaShop 8.0.1. Endpoint katalogu: <code>' . Tools::safeOutput($endpoint) . '</code></p><form method="post"><div class="form-group"><label>Adres API Allsellio</label><input class="form-control" type="url" name="api_url" value="' . $apiUrl . '" placeholder="https://allsellio.netlify.app"></div><div class="form-group"><label>ID sklepu</label><input class="form-control" name="store_id" value="' . $storeId . '"></div><div class="form-group"><label>Token API</label><input class="form-control" type="password" name="api_token" autocomplete="new-password" placeholder="Pozostaw puste, aby zachować obecny"></div><button class="btn btn-primary" name="submitAllsellio">Zapisz ustawienia</button> <button class="btn btn-default" name="checkAllsellio">Sprawdź połączenie</button> <button class="btn btn-default" name="rotateCatalog">Wygeneruj/rotuj token katalogu</button></form><hr><p>Ostatnia weryfikacja: <strong>' . Tools::safeOutput((string) Configuration::get(self::VERIFIED_AT) ?: '—') . '</strong></p></div>';
        return $html;
    }
}
