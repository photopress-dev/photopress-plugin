<?php

namespace PhotoPress\modules\media;

defined( 'ABSPATH' ) || exit;

use PhotoPress\modules\metadata\XmpReader;
use WP_REST_Request;
use WP_REST_Server;

/**
 * A tip under the Replace file button, for an image made in Lightroom Classic
 * or Capture One: the separate plugin that publishes the new version from
 * there. Whoever sees it can turn it off for good, and a website that one of
 * the plugins already publishes to has no tip for that plugin.
 *
 * The image's file is read when its details are opened (src/admin/
 * publishing-tip.js asks the route below), not for each image in the library.
 */
class PublishingTip {

	/** User meta: this user turned the tip off. */
	const OFF_META_KEY = 'photopress_publishing_tip_off';

	/** Option: the plugins that have published to this website. */
	const SEEN_OPTION = 'photopress_publishing_plugins';

	/** Each plugin, by the start of the User-Agent its requests have. */
	const USER_AGENTS = [
		'lightroom'   => 'PhotoPress-Lightroom',
		'capture-one' => 'PhotoPress-CaptureOne',
	];

	public static function addHooks() {

		add_filter( 'rest_pre_dispatch', [ self::class, 'noticePlugin' ], 10, 3 );
		add_action( 'rest_api_init', [ self::class, 'registerRoutes' ] );
	}

	public static function registerRoutes() {

		register_rest_route( MediaRest::REST_NAMESPACE, '/media/(?P<id>[\d]+)/publishing-tip', [
			'methods'             => WP_REST_Server::READABLE,
			'callback'            => static fn( WP_REST_Request $request ) => rest_ensure_response( [ 'plugin' => self::pluginFor( (int) $request['id'] ) ] ),
			'permission_callback' => [ MediaRest::class, 'canReplace' ],
			'args'                => [ 'id' => [ 'type' => 'integer' ] ],
		] );

		register_rest_route( MediaRest::REST_NAMESPACE, '/publishing-tip', [
			'methods'             => WP_REST_Server::DELETABLE,
			'callback'            => [ self::class, 'turnOff' ],
			'permission_callback' => [ MediaRest::class, 'canUpload' ],
		] );
	}

	/** Whether there is any tip for this user on this website. */
	public static function isOn() {

		return ! get_user_meta( get_current_user_id(), self::OFF_META_KEY, true ) && array_diff( array_keys( self::USER_AGENTS ), self::seen() );
	}

	/** DELETE /photopress/v1/publishing-tip: no more tips for this user. */
	public static function turnOff() {

		update_user_meta( get_current_user_id(), self::OFF_META_KEY, 1 );

		return rest_ensure_response( [ 'off' => true ] );
	}

	/** The plugin to suggest for an image, lightroom or capture-one, or ''. */
	public static function pluginFor( $id ) {

		if ( ! self::isOn() || ! wp_attachment_is_image( $id ) ) {
			return '';
		}

		// The file as uploaded: one WordPress scaled down may have lost it.
		foreach ( array_unique( array_filter( [ wp_get_original_image_path( $id ), get_attached_file( $id ) ] ) ) as $file ) {

			if ( ! is_readable( $file ) ) {
				continue;
			}

			$md = new XmpReader();
			$md->loadFromFile( $file );
			$plugin = self::pluginForSoftware( $md->getXmp( 'xmp:CreatorTool' ) );

			if ( $plugin ) {
				return in_array( $plugin, self::seen(), true ) ? '' : $plugin;
			}
		}

		return '';
	}

	/**
	 * The plugin for the software that saved a file, as it names itself in
	 * xmp:CreatorTool. Lightroom Classic is "Adobe Photoshop Lightroom
	 * Classic 15.0 (Macintosh)", and "Adobe Photoshop Lightroom 6.0" before
	 * it had that name. "Adobe Lightroom" is the other Lightroom, which the
	 * plugin does not work with.
	 */
	public static function pluginForSoftware( $software ) {

		if ( ! is_string( $software ) ) {
			return '';
		}

		if ( preg_match( '/photoshop lightroom|lightroom classic/i', $software ) ) {
			return 'lightroom';
		}

		return preg_match( '/^\s*capture one\b/i', $software ) ? 'capture-one' : '';
	}

	/** @return string[] The plugins that have published to this website. */
	private static function seen() {

		return array_filter( (array) get_option( self::SEEN_OPTION, [] ), 'is_string' );
	}

	/**
	 * rest_pre_dispatch: records the first request each plugin makes as
	 * someone who can upload. The request itself is left as it is.
	 */
	public static function noticePlugin( $result, $server, $request ) {

		$agent = (string) $request->get_header( 'user_agent' );

		foreach ( self::USER_AGENTS as $plugin => $start ) {
			if ( 0 === strpos( $agent, $start ) && ! in_array( $plugin, self::seen(), true ) && current_user_can( 'upload_files' ) ) {
				update_option( self::SEEN_OPTION, array_values( array_merge( self::seen(), [ $plugin ] ) ) );
			}
		}

		return $result;
	}
}
