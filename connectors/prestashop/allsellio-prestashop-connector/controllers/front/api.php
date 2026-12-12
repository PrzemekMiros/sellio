<?php
class AllsellioConnectorApiModuleFrontController extends ModuleFrontController
{
    public $ssl = true;

    private function respond($data, $status = 200)
    {
        http_response_code($status); header('Content-Type: application/json; charset=utf-8'); header('Cache-Control: no-store'); die(json_encode($data));
    }

    private function headerToken()
    {
        if (function_exists('getallheaders')) { foreach (getallheaders() as $name => $value) { if (strtolower($name) === 'x-sellio-catalog-token') { return trim($value); } } }
        return isset($_SERVER['HTTP_X_SELLIO_CATALOG_TOKEN']) ? trim($_SERVER['HTTP_X_SELLIO_CATALOG_TOKEN']) : '';
    }

    public function initContent()
    {
        if (!AllsellioConnector::catalogAllowed($this->headerToken())) { $this->respond(array('error' => 'Unauthorized'), 401); }
        $action = (string) Tools::getValue('action', 'connection');
        if ($action === 'connection') { $this->respond(array('service' => 'allsellio-prestashop', 'contract_version' => '1', 'platform' => 'prestashop', 'platform_version' => _PS_VERSION_, 'store_url' => $this->context->shop->getBaseURL(true))); }
        if ($action === 'categories') { $this->categories(); }
        if ($action === 'products') { $this->products(); }
        if ($action === 'order-statuses') { $this->orderStatuses(); }
        if ($action === 'order-status') { $this->orderStatus(); }
        $this->respond(array('error' => 'Not found'), 404);
    }

    private function productData($idProduct, $idAttribute = 0)
    {
        $lang = (int) $this->context->language->id; $product = new Product((int) $idProduct, false, $lang, (int) $this->context->shop->id);
        if (!Validate::isLoadedObject($product)) { return null; }
        $combination = $idAttribute ? new Combination((int) $idAttribute) : null; $cover = Product::getCover((int) $idProduct); $images = array();
        foreach ($product->getImages($lang) as $image) { $images[] = array('id' => (string) $image['id_image'], 'url' => $this->context->link->getImageLink($product->link_rewrite, $image['id_image'], ImageType::getFormattedName('large'))); }
        $price = Product::getPriceStatic((int) $idProduct, true, $idAttribute ?: null, 2); $quantity = StockAvailable::getQuantityAvailableByProduct((int) $idProduct, (int) $idAttribute);
        $shop = (int) $this->context->shop->id;
        $categoryRows = Db::getInstance()->executeS('SELECT cp.id_category, cl.name FROM `' . _DB_PREFIX_ . 'category_product` cp INNER JOIN `' . _DB_PREFIX_ . 'category_lang` cl ON cl.id_category = cp.id_category AND cl.id_lang = ' . $lang . ' AND cl.id_shop = ' . $shop . ' INNER JOIN `' . _DB_PREFIX_ . 'category_shop` cs ON cs.id_category = cp.id_category AND cs.id_shop = ' . $shop . ' WHERE cp.id_product = ' . (int) $idProduct . ' AND cp.id_category > 2 ORDER BY cl.name ASC');
        $catalogFilters = array(
            'categories' => array_map(static function ($row) { return array('id' => (string) $row['id_category'], 'name' => (string) $row['name']); }, $categoryRows ?: array()),
            'manufacturer' => $product->id_manufacturer ? array('id' => (string) $product->id_manufacturer, 'name' => (string) Manufacturer::getNameById((int) $product->id_manufacturer)) : null,
        );
        return $catalogFilters + array('id' => $idAttribute ? ((string) $idProduct . ':' . (string) $idAttribute) : (string) $idProduct, 'product_id' => (string) $idProduct, 'variation_id' => $idAttribute ? (string) $idAttribute : null, 'type' => $idAttribute ? 'variation' : 'simple', 'supported' => true, 'status' => $product->active ? 'publish' : 'draft', 'name' => $product->name, 'slug' => $product->link_rewrite, 'sku' => $combination && $combination->reference ? $combination->reference : ($product->reference ?: null), 'ean' => $combination && $combination->ean13 ? $combination->ean13 : ($product->ean13 ?: null), 'url' => $this->context->link->getProductLink($product), 'description' => $product->description, 'short_description' => $product->description_short, 'price' => number_format((float) $price, 2, '.', ''), 'currency' => $this->context->currency->iso_code, 'stock_quantity' => (int) $quantity, 'stock_status' => $quantity > 0 ? 'instock' : 'outofstock', 'images' => $images, 'created_at' => date(DATE_ATOM, strtotime($product->date_add)), 'modified_at' => date(DATE_ATOM, strtotime($product->date_upd)));
    }

    private function products()
    {
        $page = max(1, (int) Tools::getValue('page', 1)); $limit = min(100, max(1, (int) Tools::getValue('per_page', 50))); $offset = ($page - 1) * $limit; $modified = trim((string) Tools::getValue('modified_after', ''));
        $categoryIds = Tools::getValue('category_ids', array());
        if (!is_array($categoryIds)) { $categoryIds = array($categoryIds); }
        $categoryIds = array_values(array_unique(array_filter(array_map('intval', $categoryIds), static function ($id) { return $id > 2; })));
        $where = $modified ? ' AND p.date_upd > \'' . pSQL($modified) . '\'' : '';
        if ($categoryIds) { $where .= ' AND EXISTS (SELECT 1 FROM `' . _DB_PREFIX_ . 'category_product` cp WHERE cp.id_product = p.id_product AND cp.id_category IN (' . implode(',', $categoryIds) . '))'; }
        $shop = (int) $this->context->shop->id;
        $from = ' FROM `' . _DB_PREFIX_ . 'product` p INNER JOIN `' . _DB_PREFIX_ . 'product_shop` ps ON ps.id_product = p.id_product AND ps.id_shop = ' . $shop;
        $total = (int) Db::getInstance()->getValue('SELECT COUNT(*)' . $from . ' WHERE 1' . $where);
        $rows = Db::getInstance()->executeS('SELECT p.id_product' . $from . ' WHERE 1' . $where . ' ORDER BY p.id_product ASC LIMIT ' . (int) $offset . ',' . (int) $limit);
        $items = array(); foreach ($rows as $row) { $data = $this->productData((int) $row['id_product']); if ($data) { $items[] = $data; } }
        header('X-WP-Total: ' . $total); header('X-WP-TotalPages: ' . (int) ceil($total / $limit));
        $this->respond($items);
    }

    private function categories()
    {
        $shop = (int) $this->context->shop->id; $lang = (int) $this->context->language->id;
        $rows = Db::getInstance()->executeS('SELECT c.id_category, c.id_parent, cl.name FROM `' . _DB_PREFIX_ . 'category` c INNER JOIN `' . _DB_PREFIX_ . 'category_lang` cl ON cl.id_category = c.id_category AND cl.id_lang = ' . $lang . ' AND cl.id_shop = ' . $shop . ' INNER JOIN `' . _DB_PREFIX_ . 'category_shop` cs ON cs.id_category = c.id_category AND cs.id_shop = ' . $shop . ' WHERE c.id_category > 2 ORDER BY cl.name ASC');
        $this->respond(array_map(static function ($row) { return array('id' => (string) $row['id_category'], 'parent_id' => (string) $row['id_parent'], 'name' => (string) $row['name']); }, $rows ?: array()));
    }

    private function orderStatuses()
    {
        $states = OrderState::getOrderStates((int) $this->context->language->id);
        $this->respond(array_map(static function ($state) {
            return array('value' => (string) $state['id_order_state'], 'label' => (string) $state['name']);
        }, $states));
    }

    private function orderStatus()
    {
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') { $this->respond(array('error' => 'Method not allowed'), 405); }
        $input = json_decode(file_get_contents('php://input'), true); $id = (int) Tools::getValue('id'); $state = isset($input['status']) ? (int) $input['status'] : 0;
        $order = new Order($id); $orderState = new OrderState($state);
        if (!Validate::isLoadedObject($order) || !Validate::isLoadedObject($orderState)) { $this->respond(array('error' => 'Invalid order or status'), 400); }
        $history = new OrderHistory(); $history->id_order = $order->id; $history->changeIdOrderState($state, $order); $history->addWithemail();
        $this->respond(array('id' => (string) $order->id, 'status' => (string) $state));
    }
}
