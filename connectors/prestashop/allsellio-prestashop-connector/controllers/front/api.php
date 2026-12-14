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
        $language = (int) Language::getIdByIso('pl');
        if (!$language || !in_array($language, Language::getLanguages(true, (int) $this->context->shop->id, true))) { $this->respond(array('error' => 'W sklepie musi być aktywny język polski.'), 409); }
        $this->context->language = new Language($language);
        $action = (string) Tools::getValue('action', 'connection');
        if ($action === 'stock') { $this->stock(); }
        if ($action === 'connection') { $this->respond(array('service' => 'allsellio-prestashop', 'contract_version' => '1', 'module_version' => '1.1.0', 'language' => 'pl', 'capabilities' => array('categories', 'variants', 'stock_compare_and_set', 'order_status'), 'platform' => 'prestashop', 'platform_version' => _PS_VERSION_, 'store_url' => $this->context->shop->getBaseURL(true))); }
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
<<<<<<< HEAD:src/allsellio-prestashop-connector/controllers/front/api.php
        return array_merge(array('id' => $idAttribute ? ((string) $idProduct . ':' . (string) $idAttribute) : (string) $idProduct, 'product_id' => (string) $idProduct, 'variation_id' => $idAttribute ? (string) $idAttribute : null, 'type' => $idAttribute ? 'variation' : 'simple', 'supported' => true, 'status' => $product->active ? 'publish' : 'draft', 'name' => $product->name, 'slug' => $product->link_rewrite, 'sku' => $combination && $combination->reference ? $combination->reference : ($product->reference ?: null), 'ean' => $combination && $combination->ean13 ? $combination->ean13 : ($product->ean13 ?: null), 'url' => $this->context->link->getProductLink($product), 'description' => $product->description, 'short_description' => $product->description_short, 'price' => number_format((float) $price, 2, '.', ''), 'currency' => $this->context->currency->iso_code, 'stock_quantity' => (int) $quantity, 'stock_status' => $quantity > 0 ? 'instock' : 'outofstock', 'images' => $images, 'created_at' => date(DATE_ATOM, strtotime($product->date_add)), 'modified_at' => date(DATE_ATOM, strtotime($product->date_upd))), $this->productDetails($product, $idAttribute));
=======
        $shop = (int) $this->context->shop->id;
        $categoryRows = Db::getInstance()->executeS('SELECT cp.id_category, cl.name FROM `' . _DB_PREFIX_ . 'category_product` cp INNER JOIN `' . _DB_PREFIX_ . 'category_lang` cl ON cl.id_category = cp.id_category AND cl.id_lang = ' . $lang . ' AND cl.id_shop = ' . $shop . ' INNER JOIN `' . _DB_PREFIX_ . 'category_shop` cs ON cs.id_category = cp.id_category AND cs.id_shop = ' . $shop . ' WHERE cp.id_product = ' . (int) $idProduct . ' AND cp.id_category > 2 ORDER BY cl.name ASC');
        $catalogFilters = array(
            'categories' => array_map(static function ($row) { return array('id' => (string) $row['id_category'], 'name' => (string) $row['name']); }, $categoryRows ?: array()),
            'manufacturer' => $product->id_manufacturer ? array('id' => (string) $product->id_manufacturer, 'name' => (string) Manufacturer::getNameById((int) $product->id_manufacturer)) : null,
        );
        return $catalogFilters + array('id' => $idAttribute ? ((string) $idProduct . ':' . (string) $idAttribute) : (string) $idProduct, 'product_id' => (string) $idProduct, 'variation_id' => $idAttribute ? (string) $idAttribute : null, 'type' => $idAttribute ? 'variation' : 'simple', 'supported' => true, 'status' => $product->active ? 'publish' : 'draft', 'name' => $product->name, 'slug' => $product->link_rewrite, 'sku' => $combination && $combination->reference ? $combination->reference : ($product->reference ?: null), 'ean' => $combination && $combination->ean13 ? $combination->ean13 : ($product->ean13 ?: null), 'url' => $this->context->link->getProductLink($product), 'description' => $product->description, 'short_description' => $product->description_short, 'price' => number_format((float) $price, 2, '.', ''), 'currency' => $this->context->currency->iso_code, 'stock_quantity' => (int) $quantity, 'stock_status' => $quantity > 0 ? 'instock' : 'outofstock', 'images' => $images, 'created_at' => date(DATE_ATOM, strtotime($product->date_add)), 'modified_at' => date(DATE_ATOM, strtotime($product->date_upd)));
>>>>>>> 60b402a0618562581ebbb88dcb72d523d9c6fd91:connectors/prestashop/allsellio-prestashop-connector/controllers/front/api.php
    }

    private function products()
    {
        $page = max(1, (int) Tools::getValue('page', 1)); $limit = min(100, max(1, (int) Tools::getValue('per_page', 50))); $offset = ($page - 1) * $limit; $modified = trim((string) Tools::getValue('modified_after', ''));
        $categoryIds = Tools::getValue('category_ids', array());
        if (!is_array($categoryIds)) { $categoryIds = array($categoryIds); }
        if (count($categoryIds) > 100) { $this->respond(array('error' => 'Wybierz maksymalnie 100 kategorii.'), 422); }
        foreach ($categoryIds as $categoryId) {
            if (!is_scalar($categoryId) || !preg_match('/^[0-9]{1,9}$/D', (string) $categoryId) || (int) $categoryId <= 2) {
                $this->respond(array('error' => 'Nieprawidłowa kategoria. Import przerwany.'), 422);
            }
        }
        $categoryIds = array_values(array_unique(array_map('intval', $categoryIds)));
        $where = $modified ? ' AND p.date_upd > \'' . pSQL($modified) . '\'' : '';
        $shop = (int) $this->context->shop->id;
        if ($categoryIds) {
            $available = Db::getInstance()->executeS('SELECT id_category FROM `' . _DB_PREFIX_ . 'category_shop` WHERE id_shop = ' . $shop . ' AND id_category IN (' . implode(',', $categoryIds) . ')');
            if ($available === false || count($available) !== count($categoryIds)) { $this->respond(array('error' => 'Wybrana kategoria nie istnieje w tym sklepie. Odśwież listę kategorii.'), 422); }
            $where .= ' AND EXISTS (SELECT 1 FROM `' . _DB_PREFIX_ . 'category_product` cp WHERE cp.id_product = p.id_product AND cp.id_category IN (' . implode(',', $categoryIds) . '))';
        }
        $from = ' FROM `' . _DB_PREFIX_ . 'product` p INNER JOIN `' . _DB_PREFIX_ . 'product_shop` ps ON ps.id_product = p.id_product AND ps.id_shop = ' . $shop;
        $total = (int) Db::getInstance()->getValue('SELECT COUNT(*)' . $from . ' WHERE 1' . $where);
        $rows = Db::getInstance()->executeS('SELECT p.id_product' . $from . ' WHERE 1' . $where . ' ORDER BY p.id_product ASC LIMIT ' . (int) $offset . ',' . (int) $limit);
        $items = array(); foreach ($rows as $row) {
            $id = (int) $row['id_product']; $data = $this->productData($id);
            if ($data) { $items[] = $data; }
            $product = new Product($id, false, (int) $this->context->language->id, $shop);
            $variants = array();
            foreach ($product->getAttributeCombinations((int) $this->context->language->id) as $attribute) { $variants[(int) $attribute['id_product_attribute']] = true; }
            foreach (array_keys($variants) as $attributeId) { $variant = $this->productData($id, $attributeId); if ($variant) { $items[] = $variant; } }
        }
        header('X-WP-Total: ' . $total); header('X-WP-TotalPages: ' . (int) ceil($total / $limit));
        $this->respond($items);
    }

    private function categories()
    {
        $shop = (int) $this->context->shop->id; $lang = (int) $this->context->language->id;
        $rows = Db::getInstance()->executeS('SELECT c.id_category, c.id_parent, cl.name FROM `' . _DB_PREFIX_ . 'category` c INNER JOIN `' . _DB_PREFIX_ . 'category_lang` cl ON cl.id_category = c.id_category AND cl.id_lang = ' . $lang . ' AND cl.id_shop = ' . $shop . ' INNER JOIN `' . _DB_PREFIX_ . 'category_shop` cs ON cs.id_category = c.id_category AND cs.id_shop = ' . $shop . ' WHERE c.id_category > 2 ORDER BY cl.name ASC');
        $this->respond(array_map(static function ($row) { return array('id' => (string) $row['id_category'], 'parent_id' => (string) $row['id_parent'], 'name' => (string) $row['name']); }, $rows ?: array()));
    }

    private function productDetails(Product $product, $attributeId)
    {
        $lang = (int) $this->context->language->id; $shop = (int) $this->context->shop->id;
        $categories = array();
        foreach ($product->getCategories() as $id) {
            $category = new Category((int) $id, $lang, $shop);
            $categories[] = array('id' => (string) $id, 'name' => (string) $category->name);
        }
        $attributes = array();
        foreach ($product->getAttributeCombinations($lang) as $attribute) {
            if ($attributeId && (int) $attribute['id_product_attribute'] !== (int) $attributeId) { continue; }
            $name = $attribute['group_name'];
            if (!isset($attributes[$name])) { $attributes[$name] = array('name' => $name, 'options' => array(), 'variation' => true); }
            $attributes[$name]['options'][] = $attribute['attribute_name'];
            $attributes[$name]['options'] = array_values(array_unique($attributes[$name]['options']));
        }
        foreach (Product::getFrontFeaturesStatic($lang, (int) $product->id) as $feature) {
            $attributes['feature:' . $feature['id_feature']] = array('name' => $feature['name'], 'options' => array($feature['value']), 'variation' => false);
        }
        $combination = $attributeId ? new Combination((int) $attributeId) : null;
        return array('language' => 'pl', 'parent_id' => $attributeId ? (string) $product->id : null,
            'type' => $attributeId ? 'variation' : ($product->hasAttributes() ? 'variable' : 'simple'),
            'categories' => $categories, 'attributes' => array_values($attributes),
            'manufacturer' => Manufacturer::getNameById((int) $product->id_manufacturer),
            'mpn' => $combination ? $combination->mpn : $product->mpn,
            'isbn' => $combination ? $combination->isbn : $product->isbn,
            'upc' => $combination ? $combination->upc : $product->upc,
            'weight' => (float) $product->weight + ($combination ? (float) $combination->weight : 0),
            'dimensions' => array('width' => $product->width, 'height' => $product->height, 'length' => $product->depth),
            'condition' => $product->condition, 'meta_title' => $product->meta_title, 'meta_description' => $product->meta_description,
            'tax_rules_group_id' => (string) $product->id_tax_rules_group,
            'price_net' => number_format((float) Product::getPriceStatic((int) $product->id, false, $attributeId ?: null, 2), 2, '.', ''),
            'regular_price' => number_format((float) Product::getPriceStatic((int) $product->id, true, $attributeId ?: null, 2, null, false, false), 2, '.', ''),
            'minimal_quantity' => $combination ? (int) $combination->minimal_quantity : (int) $product->minimal_quantity,
            'available_for_order' => (bool) $product->available_for_order,
            'manage_stock' => true);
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
        if (!Validate::isLoadedObject($order) || !Validate::isLoadedObject($orderState) || (int) $order->id_shop !== (int) $this->context->shop->id) { $this->respond(array('error' => 'Invalid order or status'), 400); }
        if ((int) $order->getCurrentState() === $state) { $this->respond(array('id' => (string) $order->id, 'status' => (string) $state)); }
        $history = new OrderHistory(); $history->id_order = $order->id; $history->changeIdOrderState($state, $order); $history->addWithemail();
        $this->respond(array('id' => (string) $order->id, 'status' => (string) $state));
    }

    private function stock()
    {
        $shop = (int) $this->context->shop->id;
        $productId = (int) Tools::getValue('id'); $attributeId = (int) Tools::getValue('attribute_id', 0);
        $db = Db::getInstance();
        $belongs = $db->getValue('SELECT id_product FROM `' . _DB_PREFIX_ . 'product_shop` WHERE id_product=' . $productId . ' AND id_shop=' . $shop);
        if (!$belongs) { $this->respond(array('error' => 'Produkt nie należy do tego sklepu.'), 404); }
        if ($attributeId && !$db->getValue('SELECT pa.id_product_attribute FROM `' . _DB_PREFIX_ . 'product_attribute` pa INNER JOIN `' . _DB_PREFIX_ . 'product_attribute_shop` pas ON pas.id_product_attribute=pa.id_product_attribute WHERE pa.id_product=' . $productId . ' AND pa.id_product_attribute=' . $attributeId . ' AND pas.id_shop=' . $shop)) { $this->respond(array('error' => 'Nieprawidłowy wariant.'), 404); }
        $stockId = (int) StockAvailable::getStockAvailableIdByProductId($productId, $attributeId, $shop);
        if ($_SERVER['REQUEST_METHOD'] === 'GET') { $this->respond(array('quantity' => (int) StockAvailable::getQuantityAvailableByProduct($productId, $attributeId, $shop))); }
        if ($_SERVER['REQUEST_METHOD'] !== 'POST') { $this->respond(array('error' => 'Method not allowed'), 405); }
        $input = json_decode(file_get_contents('php://input'), true);
        if (!isset($input['quantity'], $input['expected_quantity']) || !is_int($input['quantity']) || !is_int($input['expected_quantity']) || $input['quantity'] < 0 || $input['quantity'] > 2147483647) { $this->respond(array('error' => 'Wymagany stan docelowy i ostatnio odczytany stan.'), 422); }
        $product = new Product($productId, false, (int) $this->context->language->id, $shop);
        if (!$attributeId && $product->hasAttributes()) { $this->respond(array('error' => 'Zmień stan konkretnego wariantu.'), 409); }
        if (Pack::isPack($productId)) { $this->respond(array('error' => 'Stan zestawu jest zarządzany w PrestaShop.'), 409); }
        $engine = $db->getValue("SELECT ENGINE FROM information_schema.TABLES WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME='" . pSQL(_DB_PREFIX_ . 'stock_available') . "'");
        if (strtoupper((string) $engine) !== 'INNODB' || !$stockId) { $this->respond(array('error' => 'Brak obsługi bezpiecznej aktualizacji stanu.'), 409); }
        if (!$db->execute('START TRANSACTION')) { $this->respond(array('error' => 'Nie udało się zablokować stanu.'), 503); }
        try {
            $lockedRows = $db->executeS('SELECT quantity, depends_on_stock FROM `' . _DB_PREFIX_ . 'stock_available` WHERE id_stock_available=' . $stockId . ' FOR UPDATE', true, false);
            $row = $lockedRows ? $lockedRows[0] : null;
            if (!$row || $row['depends_on_stock'] || (int) $row['quantity'] !== $input['expected_quantity']) {
                $db->execute('ROLLBACK');
                $this->respond(array('error' => 'Konflikt: stan w PrestaShop jest nadrzędny. Odśwież produkt przed ponowną zmianą.', 'quantity' => $row ? (int) $row['quantity'] : null), 409);
            }
            StockAvailable::setQuantity($productId, $attributeId, $input['quantity'], $shop);
            $actual = (int) $db->getValue('SELECT quantity FROM `' . _DB_PREFIX_ . 'stock_available` WHERE id_stock_available=' . $stockId, false);
            if ($actual !== $input['quantity'] || !$db->execute('COMMIT')) { throw new Exception('Nie potwierdzono zapisu stanu.'); }
            $this->respond(array('quantity' => $actual));
        } catch (Throwable $error) { $db->execute('ROLLBACK'); $this->respond(array('error' => 'Nie potwierdzono zapisu. Odczytaj aktualny stan przed ponowną próbą.'), 503); }
    }
}
