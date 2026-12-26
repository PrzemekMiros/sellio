<?php
namespace Sellio\Connector;
defined( 'ABSPATH' ) || exit;
final class Rest_API {
	public static function init() { add_action( 'rest_api_init', array( __CLASS__, 'routes' ) ); add_filter( 'woocommerce_product_data_store_cpt_get_products_query', array( __CLASS__, 'category_query' ), 10, 2 ); }
	public static function routes() { $p = array( 'methods' => 'GET', 'permission_callback' => array( __CLASS__, 'permission' ) ); register_rest_route( 'sellio/v1', '/connection', $p + array( 'callback' => array( __CLASS__, 'connection' ) ) ); register_rest_route( 'sellio/v1', '/orders/(?P<id>\\d+)', $p + array( 'callback' => array( __CLASS__, 'order' ) ) ); register_rest_route( 'sellio/v1', '/categories', $p + array( 'callback' => array( __CLASS__, 'categories' ) ) ); register_rest_route( 'sellio/v1', '/products', $p + array( 'callback' => array( __CLASS__, 'products' ), 'args' => array( 'page' => array( 'default' => 1 ), 'per_page' => array( 'default' => 50 ), 'modified_after' => array() ) ) ); register_rest_route( 'sellio/v1', '/products/(?P<id>\\d+)', $p + array( 'callback' => array( __CLASS__, 'product' ) ) ); register_rest_route( 'sellio/v1', '/products/(?P<id>\\d+)/variations', $p + array( 'callback' => array( __CLASS__, 'variations' ) ) ); register_rest_route( 'sellio/v1', '/products/(?P<id>\\d+)/stock', array( 'methods' => 'POST', 'permission_callback' => array( __CLASS__, 'permission' ), 'callback' => array( __CLASS__, 'update_stock' ) ) ); register_rest_route( 'sellio/v1', '/orders/(?P<id>\\d+)/status', array( 'methods' => 'POST', 'permission_callback' => array( __CLASS__, 'permission' ), 'callback' => array( __CLASS__, 'update_order_status' ), 'args' => array( 'status' => array( 'required' => true ) ) ) ); }
	public static function permission( $request ) { $token = $request->get_header( 'x-sellio-catalog-token' ); $hash = get_option( 'sellio_connector_catalog_token_hash' ); return $token && $hash && hash_equals( $hash, hash( 'sha256', $token ) ); }
	public static function connection() { $s = Settings::all(); return rest_ensure_response( array( 'store_id' => $s['store_id'], 'site_name' => get_bloginfo( 'name' ), 'site_url' => home_url(), 'currency' => get_woocommerce_currency(), 'timezone' => wp_timezone_string(), 'contract_version' => '1', 'plugin_version' => SELLIO_CONNECTOR_VERSION, 'capabilities' => array( 'products', 'variations', 'modified_after', 'categories', 'category_filter', 'stock_compare_and_set', 'product_stock_events' ) ) ); }
	public static function categories() {
		$terms = get_terms( array( 'taxonomy' => 'product_cat', 'hide_empty' => false, 'orderby' => 'name', 'order' => 'ASC' ) );
		if ( is_wp_error( $terms ) ) { return $terms; }
		return rest_ensure_response( array_map( static function( $term ) {
			return array( 'id' => (string) $term->term_id, 'parent_id' => (string) $term->parent, 'name' => $term->name );
		}, $terms ) );
	}
	public static function category_query( $query, $vars ) {
		if ( ! empty( $vars['sellio_category_ids'] ) ) {
			$query['tax_query'][] = array( 'taxonomy' => 'product_cat', 'field' => 'term_id', 'terms' => $vars['sellio_category_ids'], 'operator' => 'IN', 'include_children' => false );
		}
		return $query;
	}
	public static function products( $r ) {
		$ids = isset( $r['category_ids'] ) ? $r['category_ids'] : array();
		if ( ! is_array( $ids ) || count( $ids ) > 100 ) { return new \WP_Error( 'sellio_categories', 'Wybierz maksymalnie 100 kategorii.', array( 'status' => 422 ) ); }
		foreach ( $ids as $id ) {
			if ( ! is_scalar( $id ) || ! preg_match( '/^[0-9]{1,9}$/D', (string) $id ) || (int) $id < 1 ) { return new \WP_Error( 'sellio_categories', 'Nieprawidłowa kategoria.', array( 'status' => 422 ) ); }
			$term = get_term( (int) $id, 'product_cat' );
			if ( ! $term || is_wp_error( $term ) ) { return new \WP_Error( 'sellio_categories', 'Kategoria nie istnieje. Odśwież listę kategorii.', array( 'status' => 422 ) ); }
		}
		$ids = array_values( array_unique( array_map( 'intval', $ids ) ) ); sort( $ids, SORT_NUMERIC );
		$per = min( 100, max( 1, absint( $r['per_page'] ) ) );
		$args = array( 'limit' => $per, 'page' => max( 1, absint( $r['page'] ) ), 'paginate' => true, 'orderby' => 'ID', 'order' => 'ASC', 'type' => array( 'simple', 'variable', 'grouped', 'external' ) );
		if ( $ids ) { $args['sellio_category_ids'] = $ids; }
		if ( $r['modified_after'] ) { $args['date_modified'] = '>' . sanitize_text_field( $r['modified_after'] ); }
		$result = wc_get_products( $args );
		$response = rest_ensure_response( array_map( array( 'Sellio\\Connector\\Serializer', 'product' ), $result->products ) );
		$response->header( 'X-WP-Total', $result->total ); $response->header( 'X-WP-TotalPages', $result->max_num_pages );
		$response->header( 'X-Sellio-Category-Scope', $ids ? implode( ',', $ids ) : '*' );
		return $response;
	}
	public static function product( $r ) { $p = wc_get_product( absint( $r['id'] ) ); return $p ? rest_ensure_response( Serializer::product( $p ) ) : new \WP_Error( 'sellio_not_found', __( 'Produkt nie istnieje.', 'sellio-connector' ), array( 'status' => 404 ) ); }
	public static function variations( $r ) { $p = wc_get_product( absint( $r['id'] ) ); if ( ! $p || ! $p->is_type( 'variable' ) ) { return new \WP_Error( 'sellio_not_found', __( 'Produkt wariantowy nie istnieje.', 'sellio-connector' ), array( 'status' => 404 ) ); } return rest_ensure_response( array_map( static function( $id ) { $v = wc_get_product( $id ); $d = Serializer::product( $v ); $d['inherits_manage_stock'] = 'parent' === $v->get_manage_stock(); return $d; }, $p->get_children() ) ); }
	public static function order( $r ) { $order = wc_get_order( absint( $r['id'] ) ); if ( ! $order ) { return new \WP_Error( 'sellio_not_found', 'Order not found', array( 'status' => 404 ) ); } return rest_ensure_response( Serializer::order( $order ) ); }
	public static function update_stock( $r ) { $product = wc_get_product( absint( $r['id'] ) ); if ( ! $product ) { return new \WP_Error( 'sellio_not_found', __( 'Produkt nie istnieje.', 'sellio-connector' ), array( 'status' => 404 ) ); } $input = $r->get_json_params(); $quantity = isset( $input['quantity'] ) ? $input['quantity'] : null; $expected = isset( $input['expected_quantity'] ) ? $input['expected_quantity'] : null; if ( ! $product->managing_stock() || ! is_int( $quantity ) || $quantity < 0 || ! is_int( $expected ) || $expected < 0 ) { return new \WP_Error( 'sellio_stock', __( 'Stan musi być liczbą całkowitą, a produkt musi zarządzać stanem.', 'sellio-connector' ), array( 'status' => 422 ) ); } $current = $product->get_stock_quantity(); if ( ! is_numeric( $current ) || (int) $current !== $expected ) { return new \WP_Error( 'sellio_stock_conflict', __( 'Stan produktu zmienił się. Odśwież go przed synchronizacją.', 'sellio-connector' ), array( 'status' => 409, 'quantity' => $current ) ); } $updated = wc_update_product_stock( $product, $quantity, 'set' ); if ( false === $updated ) { return new \WP_Error( 'sellio_stock_failed', __( 'WooCommerce nie potwierdził zmiany stanu.', 'sellio-connector' ), array( 'status' => 503 ) ); } $fresh = wc_get_product( $product->get_id() ); return rest_ensure_response( array( 'id' => (string) $product->get_id(), 'quantity' => (int) $fresh->get_stock_quantity(), 'stock_status' => $fresh->get_stock_status() ) ); }
	public static function update_order_status( $r ) { $order = wc_get_order( absint( $r['id'] ) ); if ( ! $order ) { return new \WP_Error( 'sellio_not_found', __( 'Zamówienie nie istnieje.', 'sellio-connector' ), array( 'status' => 404 ) ); } $status = sanitize_key( $r['status'] ); if ( ! in_array( $status, array( 'pending', 'on-hold', 'processing', 'completed', 'cancelled', 'refunded', 'failed' ), true ) ) { return new \WP_Error( 'sellio_status', __( 'Nieprawidłowy status zamówienia.', 'sellio-connector' ), array( 'status' => 400 ) ); } $order->update_status( $status, __( 'Status zmieniony z Sellio.', 'sellio-connector' ) ); return rest_ensure_response( array( 'id' => (string) $order->get_id(), 'status' => $order->get_status() ) ); }
}
