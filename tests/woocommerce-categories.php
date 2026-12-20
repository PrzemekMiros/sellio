<?php
// Isolated contract test: actual connector code, synthetic WooCommerce data.
namespace Sellio\Connector { class Serializer { public static function product($p) { return $p; } } }
namespace {
define('ABSPATH', __DIR__);
class WP_Error { public function __construct(...$args) {} }
class TestResponse {
    public $headers = array(); public $data;
    public function __construct($data) { $this->data = $data; }
    public function header($key, $value) { $this->headers[$key] = $value; }
}
function is_wp_error($v) { return $v instanceof WP_Error; }
function rest_ensure_response($v) { return new TestResponse($v); }
function absint($v) { return abs((int)$v); }
function sanitize_text_field($v) { return $v; }
function get_terms($args) { return array((object)array('term_id'=>1,'parent'=>0,'name'=>'Parts')); }
function get_term($id, $taxonomy) { return in_array($id, array(1,7), true) ? (object)array('term_id'=>$id) : null; }
function wc_get_products($args) {
    $query = \Sellio\Connector\Rest_API::category_query(array(), $args);
    $products = array(array('id'=>1,'categories'=>array(1,7)),array('id'=>2,'categories'=>array(7)),array('id'=>3,'categories'=>array(9)));
    if (isset($query['tax_query'])) {
        $filter=$query['tax_query'][0];
        check($filter['include_children'] === false && $filter['operator'] === 'IN', 'Exact category OR query');
        $products=array_values(array_filter($products, function($p) use ($filter) { return array_intersect($p['categories'],$filter['terms']); }));
    }
    return (object)array('products'=>array_slice($products,($args['page']-1)*$args['limit'],$args['limit']), 'total'=>count($products), 'max_num_pages'=>ceil(count($products)/$args['limit']));
}
function check($ok,$message) { if (!$ok) throw new \RuntimeException($message); }
require __DIR__.'/../connectors/woocommerce/sellio-connector-wp-plugin/includes/class-rest-api.php';
$base=array('page'=>1,'per_page'=>1,'modified_after'=>null);
$all=\Sellio\Connector\Rest_API::products($base);
check($all->headers['X-WP-Total']===3 && $all->headers['X-Sellio-Category-Scope']==='*','All products');
$filtered=\Sellio\Connector\Rest_API::products($base+array('category_ids'=>array('7','1','7')));
check($filtered->headers['X-Sellio-Category-Scope']==='1,7' && $filtered->headers['X-WP-Total']===2,'Normalized scope and no duplicate products');
check($filtered->headers['X-WP-TotalPages']==2,'Filtered pagination');
$page2=\Sellio\Connector\Rest_API::products(array_merge($base,array('page'=>2,'category_ids'=>array('7'))));
check($page2->data[0]['id']===2,'Second page retains filter');
foreach (array('7',array('0'),array('9'),array('bad'),array(array('7')),array_fill(0,101,'7')) as $ids) {
    check(is_wp_error(\Sellio\Connector\Rest_API::products($base+array('category_ids'=>$ids))), 'Invalid selection must not broaden import');
}
check(\Sellio\Connector\Rest_API::categories()->data[0]['id']==='1','Category listing');
echo "WooCommerce category contract: passed\n";
}
