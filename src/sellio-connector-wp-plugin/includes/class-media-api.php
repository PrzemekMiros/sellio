<?php
namespace Sellio\Connector;
defined( 'ABSPATH' ) || exit;
final class Media_API {
	public static function routes() {
		register_rest_route( 'sellio/v1', '/media', array(
			'methods' => 'POST', 'permission_callback' => array( 'Sellio\\Connector\\Rest_API', 'permission' ),
			'callback' => array( __CLASS__, 'upload' ),
		) );
	}
	public static function upload( $request ) {
		$files = $request->get_file_params(); $file = isset( $files['file'] ) ? $files['file'] : null;
		if ( ! is_array( $file ) || UPLOAD_ERR_OK !== ( $file['error'] ?? null ) || empty( $file['tmp_name'] ) || (int) ( $file['size'] ?? 0 ) < 1 || (int) $file['size'] > 5 * 1024 * 1024 ) {
			return new \WP_Error( 'sellio_media_upload', __( 'Wybierz zdjÄ™cie o rozmiarze do 5 MB.', 'sellio-connector' ), array( 'status' => 400 ) );
		}
		$name = sanitize_file_name( $file['name'] ?? '' );
		$checked = wp_check_filetype_and_ext( $file['tmp_name'], $name );
		if ( empty( $checked['type'] ) || ! in_array( $checked['type'], array( 'image/jpeg', 'image/png', 'image/webp', 'image/gif' ), true ) ) {
			return new \WP_Error( 'sellio_media_type', __( 'Dozwolone sÄ… pliki JPG, PNG, WebP lub GIF.', 'sellio-connector' ), array( 'status' => 400 ) );
		}
		require_once ABSPATH . 'wp-admin/includes/file.php';
		require_once ABSPATH . 'wp-admin/includes/media.php';
		require_once ABSPATH . 'wp-admin/includes/image.php';
		$attachment_id = media_handle_sideload( $file, 0 );
		if ( is_wp_error( $attachment_id ) ) {
			if ( ! empty( $file['tmp_name'] ) && file_exists( $file['tmp_name'] ) ) { @unlink( $file['tmp_name'] ); }
			return $attachment_id;
		}
		return new \WP_REST_Response( array(
			'id' => (int) $attachment_id, 'url' => wp_get_attachment_url( $attachment_id ),
			'alt' => get_post_meta( $attachment_id, '_wp_attachment_image_alt', true ),
		), 201 );
	}
}
add_action( 'rest_api_init', array( 'Sellio\\Connector\\Media_API', 'routes' ) );
