<?php

namespace PhotoPress\modules\media;

defined( 'ABSPATH' ) || exit;

/**
 * A Replace file button with an image's details, in the media modal and on
 * the image's edit screen. It sends the chosen file to Replace File
 * (MediaRest), which reads the new file's metadata as for an upload: there
 * is no way to ask otherwise from here.
 */
class ReplaceFileButton {

	const HANDLE     = 'photopress-replace-file';
	const TIP_HANDLE = 'photopress-publishing-tip';

	const TIP_CSS = '.photopress-publishing-tip__box{display:flex;gap:12px;box-sizing:border-box;max-width:420px;margin:12px 0 4px;padding:12px 14px;background:#fff;border:1px solid #c3c4c7;border-radius:4px;color:#3c434a;font-size:12px;line-height:1.5}.photopress-publishing-tip__text{display:flex;flex-direction:column;gap:6px;min-width:0}.photopress-publishing-tip__icon{display:flex;flex:none;align-items:center;justify-content:center;box-sizing:border-box;width:36px;height:36px;border:1px solid #c8c4bd;border-radius:7px;background:#fff}.photopress-publishing-tip__icon.is-lightroom{border-color:#001e36;background:#001e36}.photopress-publishing-tip__icon img{width:26px;height:26px}.photopress-publishing-tip__box strong{color:#1d2327;font-size:13px}.photopress-publishing-tip__links{display:flex;flex-wrap:wrap;justify-content:space-between;gap:4px 16px}.photopress-publishing-tip__links .button-link{color:#50575e;font-size:12px}';

	public static function addHooks() {

		add_filter( 'attachment_fields_to_edit', [ self::class, 'field' ], 10, 2 );

		// The media modal is filled in by Ajax, after the page has loaded.
		add_action( 'wp_enqueue_media', [ self::class, 'enqueue' ] );
	}

	/**
	 * attachment_fields_to_edit: the button, for images that whoever is
	 * looking may replace (MediaRest::canReplace).
	 */
	public static function field( $fields, $post ) {

		if ( ! wp_attachment_is_image( $post->ID ) || ! current_user_can( 'upload_files' ) || ! current_user_can( 'edit_post', $post->ID ) ) {
			return $fields;
		}

		$fields['photopress_replace_file'] = [
			'label' => __( 'File' ),
			'input' => 'html',
			'html'  => sprintf(
				'<span class="photopress-replace-file" data-id="%d"><button type="button" class="button">%s</button> <input type="file" accept="image/*" hidden> <span class="photopress-replace-file__status" role="status"></span></span>%s',
				$post->ID,
				esc_html__( 'Replace file' ),
				// Filled in by publishing-tip.js, for an image that has a tip.
				PublishingTip::isOn() ? sprintf( '<span class="photopress-publishing-tip" data-id="%d"></span>', $post->ID ) : ''
			),
			'helps' => __( 'Upload a new file for this image. Its address stays the same, and its title, caption, description, alt text and terms are read from the new file.' ),
		];

		// The edit screen prints the fields in its body: the script follows
		// in the footer.
		self::enqueue();

		return $fields;
	}

	public static function enqueue() {

		self::enqueueBuild( self::HANDLE, 'replace-file.build' );

		if ( PublishingTip::isOn() && self::enqueueBuild( self::TIP_HANDLE, 'publishing-tip.build' ) ) {
			wp_register_style( self::TIP_HANDLE, false, [], PHOTOPRESS_CORE_VERSION );
			wp_enqueue_style( self::TIP_HANDLE );
			wp_add_inline_style( self::TIP_HANDLE, self::TIP_CSS );
			wp_add_inline_script( self::TIP_HANDLE, 'window.photopressPublishingTip = ' . wp_json_encode( [ 'images' => plugins_url( 'static/images/', PHOTOPRESS_CORE_PATH . 'photopress.php' ) ] ) . ';', 'before' );
		}
	}

	/** @return bool Whether it was added now, and not before. */
	private static function enqueueBuild( $handle, $build ) {

		if ( wp_script_is( $handle ) ) {
			return false;
		}

		$asset = \photopress_util::getBuildAsset( $build );

		wp_enqueue_script(
			$handle,
			plugins_url( '/', __FILE__ ) . '../../dist/' . $build . '.js',
			array_unique( array_merge( [ 'wp-i18n' ], $asset['dependencies'] ) ),
			$asset['version'],
			true
		);

		return true;
	}
}
