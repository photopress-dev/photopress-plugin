<?php

namespace PhotoPress\modules\images;

defined( 'ABSPATH' ) || exit;

use photopress_module;
use pp_api;
use PhotoPress\jobs\ImageQuery;
use PhotoPress\jobs\Jobs;
use PhotoPress\modules\media\OffloadMedia;
use WP_Error;

/**
 * Images Module
 *
 * The quality WordPress saves JPEG and WebP images at, which of the
 * registered image sizes are made, and a background job that makes each
 * image's sizes again after either changes.
 */
class images extends photopress_module {

	public $label = 'Image Sizes';

	/**
	 * JPEG and WebP quality, out of 100. WordPress's own is 82, which shows
	 * on detailed photographs; at 92 the difference from the original is not
	 * visible, at well under half the size of 100.
	 */
	const DEFAULT_QUALITY = 92;

	/**
	 * The quality an image's sizes were made at. Which sizes it has, and
	 * whether it was scaled down, are in WordPress's own metadata; the
	 * quality is not.
	 */
	const QUALITY_META = '_photopress_quality';

	/**
	 * The quality images without QUALITY_META are taken to have been made
	 * at: the setting when this was first needed.
	 */
	const ASSUMED_QUALITY_OPTION = 'photopress_images_assumed_quality';

	/**
	 * Before QUALITY_META (1.9.0): a hash of the settings an image was made
	 * with. Deleted when the image is regenerated.
	 */
	const SIGNATURE_META = '_photopress_sizes_signature';

	const JOB = 'images.regenerate';

	public function definePublicHooks() {

		add_filter( 'wp_editor_set_quality', [ self::class, 'quality' ], 10, 2 );
		add_filter( 'intermediate_image_sizes_advanced', [ self::class, 'enabledSizes' ] );
		// The sizes a browser makes of an upload (WordPress 7.1's block
		// editor, 7.2's Media Library), from the list the server gives it.
		add_filter( 'wp_get_missing_image_subsizes', [ self::class, 'enabledSizes' ] );
		add_filter( 'rest_request_before_callbacks', [ self::class, 'noteFinalize' ], 10, 3 );
		add_filter( 'rest_request_after_callbacks', [ self::class, 'endFinalize' ] );
		add_action( 'rest_api_init', [ self::class, 'registerRoutes' ] );
		add_filter( 'wp_generate_attachment_metadata', [ self::class, 'markUpToDate' ], 10, 3 );
		add_filter( 'wp_image_editors', [ self::class, 'limitEditors' ] );

		Jobs::register( self::JOB, [
			'label'         => __( 'Regenerate image sizes' ),
			'description'   => __( 'Gives every image the sizes and quality set here, from its original.' ),
			// The images that need work, unless all.
			'count'         => static fn( $args ) => self::countImages( $args + [ 'outdated' => empty( $args['all'] ) ] ),
			'items'         => [ self::class, 'nextImages' ],
			'process'       => [ self::class, 'regenerate' ],
			// Image processing is the heaviest work a site does: a few images
			// at a time, resting between batches, and not while the server is
			// busy.
			'batch_seconds' => 10,
			'batch_items'   => 5,
			'pace'          => true,
			'finish'        => [ self::class, 'finished' ],
		] );
	}

	/**
	 * wp_editor_set_quality: the quality setting, for JPEG and WebP. Other
	 * formats keep WordPress's quality, as theirs is not on the same scale.
	 */
	public static function quality( $quality, $mime_type = '' ) {

		if ( ! in_array( $mime_type, [ 'image/jpeg', 'image/webp' ], true ) ) {
			return $quality;
		}

		$setting = (int) pp_api::getOption( 'core', 'images', 'quality' );

		return $setting >= 1 && $setting <= 100 ? $setting : $quality;
	}

	/**
	 * The sizes turned off, by name.
	 *
	 * @return string[]
	 */
	public static function disabledSizes() {

		$list = (string) pp_api::getOption( 'core', 'images', 'disabled_sizes' );

		return array_values( array_filter( array_map( 'trim', explode( ',', $list ) ), 'strlen' ) );
	}

	/**
	 * intermediate_image_sizes_advanced: the sizes WordPress makes for an
	 * image, less those turned off. They stay registered, so this page can
	 * list them and themes can still ask for them by name (they get the
	 * nearest size there is).
	 */
	public static function enabledSizes( $sizes ) {

		return array_diff_key( (array) $sizes, array_flip( self::disabledSizes() ) );
	}

	/**
	 * What new images get: the quality and the sizes made, as WordPress
	 * describes them. $given: quality and disabled_sizes to use instead of
	 * those saved, for the images a change would affect.
	 */
	public static function settings( $given = [] ) {

		$disabled = array_key_exists( 'disabled_sizes', $given )
			? array_filter( array_map( 'trim', is_array( $given['disabled_sizes'] ) ? $given['disabled_sizes'] : explode( ',', (string) $given['disabled_sizes'] ) ), 'strlen' )
			: self::disabledSizes();
		$quality = array_key_exists( 'quality', $given ) ? (int) $given['quality'] : (int) pp_api::getOption( 'core', 'images', 'quality' );

		return [
			'quality'   => $quality >= 1 && $quality <= 100 ? $quality : 82,
			'sizes'     => array_diff_key( (array) wp_get_registered_image_subsizes(), array_flip( $disabled ) ),
		];
	}

	/**
	 * The quality images made before PhotoPress recorded it are taken to
	 * have: the setting the first time this is asked.
	 */
	public static function assumedQuality() {

		$assumed = (int) get_option( self::ASSUMED_QUALITY_OPTION, 0 );

		if ( ! $assumed ) {
			$assumed = self::settings()['quality'];
			add_option( self::ASSUMED_QUALITY_OPTION, $assumed, '', false );
		}

		return $assumed;
	}

	/**
	 * What an image needs for its sizes to be as $settings say, from its
	 * metadata and the quality it was made at: 'full', every size made again
	 * from the original, when the quality (JPEG and WebP only) is another;
	 * 'missing', the sizes turned on that it lacks and its original is large
	 * enough for; or null, nothing.
	 *
	 * A size turned off is nothing to do: images keep the sizes they have,
	 * files and metadata together. Nor is a change to WordPress's big image
	 * threshold: like the sizes' dimensions, it is WordPress's, and applies
	 * to an image when its sizes are next made from the original.
	 *
	 * @return string|null
	 */
	public static function work( $meta, $mime, $quality, $settings ) {

		if ( ! is_array( $meta ) || empty( $meta['width'] ) || empty( $meta['height'] ) ) {
			return 'full';
		}

		if ( in_array( $mime, [ 'image/jpeg', 'image/webp' ], true ) && (int) $quality !== $settings['quality'] ) {
			return 'full';
		}

		// WordPress makes the sizes from the original, so one larger than a
		// -scaled copy is made when the original is large enough for it.
		$scaled = ! empty( $meta['original_image'] ) && preg_match( '/-scaled\.[a-z0-9]+$/i', (string) ( $meta['file'] ?? '' ) );
		$original = null;

		foreach ( $settings['sizes'] as $name => $size ) {
			if ( isset( $meta['sizes'][ $name ] ) ) {
				continue;
			}
			$fits = static fn( $dims ) => (bool) image_resize_dimensions( (int) $dims[0], (int) $dims[1], (int) $size['width'], (int) $size['height'], $size['crop'] ?? false );
			if ( $fits( [ $meta['width'], $meta['height'] ] ) ) {
				return 'missing';
			}
			if ( $scaled ) {
				$original = $original ?? self::originalSize( $meta );
				if ( $original && $fits( $original ) ) {
					return 'missing';
				}
			}
		}

		return null;
	}

	/**
	 * A scaled image's original's width and height, from its file's header,
	 * or [] when the file is not on this server.
	 */
	private static function originalSize( $meta ) {

		$dir = dirname( (string) $meta['file'] );
		$file = trailingslashit( wp_get_upload_dir()['basedir'] ) . ( '.' === $dir ? '' : $dir . '/' ) . wp_basename( $meta['original_image'] );
		$size = is_readable( $file ) ? wp_getimagesize( $file ) : false;

		return $size ? [ (int) $size[0], (int) $size[1] ] : [];
	}

	/**
	 * The quality an image was made at, as recorded or assumed.
	 */
	public static function qualityOf( $id ) {

		$quality = (int) get_post_meta( $id, self::QUALITY_META, true );

		return $quality ?: self::assumedQuality();
	}

	/**
	 * The hash images were marked with in 1.9.0.
	 */
	public static function legacySignature() {

		$sizes = self::enabledSizes( wp_get_registered_image_subsizes() );
		ksort( $sizes );

		return md5( wp_json_encode( [
			'sizes'     => $sizes,
			'quality'   => self::quality( 82, 'image/jpeg' ),
			'threshold' => (int) apply_filters( 'big_image_size_threshold', 2560, [ 0, 0 ], '', 0 ),
		] ) );
	}

	/**
	 * Whether the REST request being served finishes an upload whose sizes a
	 * browser made: POST /wp/v2/media/<id>/finalize.
	 */
	private static $finalizing = false;

	/** rest_request_before_callbacks: notes a finalize request. */
	public static function noteFinalize( $response, $handler = null, $request = null ) {

		self::$finalizing = $request instanceof \WP_REST_Request && 1 === preg_match( '#^/wp/v2/media/\d+/finalize$#', $request->get_route() );

		return $response;
	}

	/** rest_request_after_callbacks: the request is over. */
	public static function endFinalize( $response ) {

		self::$finalizing = false;

		return $response;
	}

	/**
	 * wp_generate_attachment_metadata: an image uploaded now is made at the
	 * quality as it is. Its sizes are made on upload ("create"), or by the
	 * browser, which uses this quality too and ends with finalize ("update").
	 * Other updates add sizes to older ones, made at another quality perhaps.
	 */
	public static function markUpToDate( $metadata, $id, $context = 'create' ) {

		if ( ( 'create' === $context || self::$finalizing ) && ! empty( $metadata['sizes'] ) ) {
			update_post_meta( $id, self::QUALITY_META, self::settings()['quality'] );
		}

		return $metadata;
	}

	/**
	 * Whether WP Offload Media removes files from this server once they are
	 * offloaded: then the originals are not here to make sizes from.
	 */
	public static function offloadRemovesLocalFiles() {

		return OffloadMedia::removesLocalFiles();
	}

	/**
	 * GET /photopress/v1/image-sizes: every registered size, whether it is
	 * made, and how many images need their sizes made again.
	 *
	 * POST /photopress/v1/image-sizes/scope: how many images would need their
	 * sizes made again with the settings given (quality, disabled_sizes).
	 */
	public static function registerRoutes() {

		register_rest_route( 'photopress/v1', '/image-sizes', [
			'methods'             => 'GET',
			'callback'            => [ self::class, 'status' ],
			'permission_callback' => static fn() => current_user_can( 'manage_options' ),
		] );

		register_rest_route( 'photopress/v1', '/image-sizes/scope', [
			'methods'             => 'POST',
			'callback'            => [ self::class, 'scope' ],
			'permission_callback' => static fn() => current_user_can( 'manage_options' ),
			'args'                => [
				'settings' => [
					'type'    => 'object',
					'default' => [],
				],
			],
		] );
	}

	public static function scope( $request ) {

		$settings = array_intersect_key( (array) $request->get_param( 'settings' ), array_flip( [ 'quality', 'disabled_sizes' ] ) );

		return [ 'affected' => self::countImages( [ 'outdated' => true, 'settings' => $settings ] ) ];
	}

	public static function status() {

		$disabled = self::disabledSizes();
		$core = [ 'thumbnail', 'medium', 'medium_large', 'large', '1536x1536', '2048x2048' ];
		$sizes = [];

		foreach ( wp_get_registered_image_subsizes() as $name => $size ) {
			$sizes[] = [
				'name'    => $name,
				'width'   => (int) $size['width'],
				'height'  => (int) $size['height'],
				'crop'    => ! empty( $size['crop'] ),
				'core'    => in_array( $name, $core, true ),
				'enabled' => ! in_array( $name, $disabled, true ),
			];
		}

		return [
			'sizes'              => $sizes,
			'images'             => self::countImages(),
			'outdated'           => self::countImages( [ 'outdated' => true ] ),
			'localFilesRemoved'  => self::offloadRemovesLocalFiles(),
		];
	}

	/**
	 * The images: all of them, or those in $args['ids']; with
	 * $args['outdated'], only those that need work for their sizes to be as
	 * the settings say (or $args['settings'], as given to settings()).
	 */
	public static function countImages( $args = [] ) {

		if ( empty( $args['outdated'] ) ) {
			return ImageQuery::count( $args );
		}

		$count = 0;
		$after = 0;

		while ( $rows = self::rows( $after, 1000, $args ) ) {
			$count += count( array_filter( $rows ) );
			$after = array_key_last( $rows );
		}

		return $count;
	}

	/**
	 * The next images after $after, by ID, for the job: those that need
	 * work, unless $args['all'].
	 */
	public static function nextImages( $after, $limit, $args = [] ) {

		if ( ! empty( $args['all'] ) ) {
			return array_keys( self::rows( $after, $limit, $args, false ) );
		}

		$ids = [];

		while ( count( $ids ) < $limit && ( $rows = self::rows( $after, 500, $args ) ) ) {
			$ids = array_merge( $ids, array_keys( array_filter( $rows ) ) );
			$after = array_key_last( $rows );
		}

		return array_slice( $ids, 0, $limit );
	}

	/**
	 * Up to $limit images after $after, by ID: for each, whether it needs
	 * work, from its metadata and quality (with $judge; otherwise true).
	 *
	 * @return array<int, bool>
	 */
	private static function rows( $after, $limit, $args, $judge = true ) {

		global $wpdb;

		$where = ImageQuery::where( 'p', $args ) . $wpdb->prepare( ' AND p.ID > %d ORDER BY p.ID LIMIT %d', (int) $after, (int) $limit );

		if ( ! $judge ) {
			// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared
			return array_fill_keys( array_map( 'intval', $wpdb->get_col( "SELECT p.ID FROM {$wpdb->posts} p WHERE $where" ) ), true );
		}

		// phpcs:ignore WordPress.DB.DirectDatabaseQuery, WordPress.DB.PreparedSQL.NotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare(
			"SELECT p.ID, p.post_mime_type, a.meta_value AS meta, q.meta_value AS quality FROM {$wpdb->posts} p
			LEFT JOIN {$wpdb->postmeta} a ON a.post_id = p.ID AND a.meta_key = '_wp_attachment_metadata'
			LEFT JOIN {$wpdb->postmeta} q ON q.post_id = p.ID AND q.meta_key = %s
			WHERE ",
			self::QUALITY_META
		) . $where );

		$settings = self::settings( (array) ( $args['settings'] ?? [] ) );
		$assumed = self::assumedQuality();
		$out = [];

		foreach ( $rows as $row ) {
			$out[ (int) $row->ID ] = null !== self::work( maybe_unserialize( $row->meta ), $row->post_mime_type, (int) $row->quality ?: $assumed, $settings );
		}

		return $out;
	}

	/**
	 * Brings an image's sizes up to date with the settings, doing only what
	 * it needs (see work()): nothing; making the sizes turned on that it
	 * lacks; or, with $args['all'] too, making every size again from its
	 * original upload as WordPress does on upload (a -scaled copy is made
	 * again, or not, by the threshold as it is now). Sizes turned off that
	 * it has are kept, files and metadata.
	 *
	 * @return true|WP_Error
	 */
	public static function regenerate( $id, $args = [] ) {

		$settings = self::settings();
		$meta = wp_get_attachment_metadata( $id );
		$work = empty( $args['all'] ) ? self::work( $meta, get_post_mime_type( $id ), self::qualityOf( $id ), $settings ) : 'full';

		if ( null === $work ) {
			return true;
		}

		$original = wp_get_original_image_path( $id );

		if ( ! $original || ! is_readable( $original ) ) {
			return new WP_Error( 'photopress_regenerate_missing', self::offloadRemovesLocalFiles()
				? __( 'The original file is not on this server: Offload Media removed it.' )
				: __( 'The original file is not on this server.' ) );
		}

		if ( ! function_exists( 'wp_generate_attachment_metadata' ) ) {
			require_once ABSPATH . 'wp-admin/includes/image.php';
		}

		self::limitImagick( true );

		// WordPress saves the metadata as it makes each size; Offload Media
		// uploads the finished set once.
		$meta = OffloadMedia::withUploadHeld( static fn() => self::makeSizes( $id, $meta, $work, $original ) );

		if ( $meta instanceof WP_Error ) {
			return $meta;
		}

		if ( empty( $meta ) || ! is_array( $meta ) ) {
			return new WP_Error( 'photopress_regenerate_failed', __( 'WordPress could not make this image\'s sizes.' ) );
		}

		wp_update_attachment_metadata( $id, $meta );
		update_post_meta( $id, self::QUALITY_META, $settings['quality'] );
		delete_post_meta( $id, self::SIGNATURE_META );

		// Every size made again, under the same names; sizes only added
		// have new ones.
		if ( 'full' === $work ) {
			/**
			 * Fires when an image's files were written again under the same
			 * URLs, so copies cached elsewhere (a CDN) are out of date.
			 *
			 * @param int $id Attachment ID.
			 */
			do_action( 'photopress_image_files_rewritten', $id );
		}

		return true;
	}

	/**
	 * An image's sizes made: every one from its original ('full'), or those
	 * turned on that it lacks. WordPress saves the metadata after each size
	 * it adds to it (wp_update_image_subsizes()), so a failure midway leaves
	 * the sizes it had and those made so far.
	 *
	 * @return array|false|WP_Error The metadata, not yet saved.
	 */
	private static function makeSizes( $id, $meta, $work, $original ) {

		if ( 'full' === $work ) {
			return self::makeAllSizes( $id, $meta, $original );
		}

		// WordPress makes the sizes its metadata lacks, turned off or not:
		// those turned on only.
		$only = static fn( $missing ) => self::enabledSizes( $missing );
		add_filter( 'wp_get_missing_image_subsizes', $only );
		$meta = wp_update_image_subsizes( $id );
		remove_filter( 'wp_get_missing_image_subsizes', $only );

		return $meta;
	}

	/**
	 * Every size of an image made again from its original, with its file and
	 * metadata as stored left as they are until all are made. WordPress saves
	 * both as it goes (wp_create_image_subsizes()), starting from metadata
	 * without the sizes the image had, and points the image at the original
	 * or at a -scaled copy: its saves of them for this image (and of the
	 * quality, see markUpToDate()) are held back meanwhile, and the result is
	 * saved by regenerate() once complete.
	 *
	 * A failure, an exception or a PHP that dies midway leaves the image as
	 * it was, files and metadata together: a size made again has the name it
	 * had, over the old file. Files the attempt made under names the image
	 * does not have are deleted on a failure, and made again under the same
	 * names by the next attempt after a death, so running it again ends as
	 * running it once.
	 *
	 * @return array|WP_Error The metadata, not yet saved.
	 */
	private static function makeAllSizes( $id, $meta, $original ) {

		$attached = (string) get_attached_file( $id, true );
		$dir = dirname( $attached );
		$before = is_array( $meta ) ? (array) ( $meta['sizes'] ?? [] ) : [];
		$file = $original;
		$made = [];

		$held = [ '_wp_attached_file', '_wp_attachment_metadata', self::QUALITY_META ];
		$hold = static fn( $check, $object_id, $key ) => (int) $object_id === (int) $id && in_array( $key, $held, true ) ? true : $check;
		$point = static function ( $path, $object_id ) use ( $id, &$file ) {
			if ( (int) $object_id === (int) $id ) {
				$file = $path;
			}
			return $path;
		};
		$track = static function ( $path ) use ( &$made ) {
			$made[] = $path;
			return $path;
		};

		add_filter( 'update_post_metadata', $hold, 10, 3 );
		add_filter( 'add_post_metadata', $hold, 10, 3 );
		add_filter( 'update_attached_file', $point, 10, 2 );
		add_filter( 'image_make_intermediate_size', $track );

		try {
			$new = wp_generate_attachment_metadata( $id, $original );
		} catch ( \Throwable $e ) {
			$new = new WP_Error( 'photopress_regenerate_failed', $e->getMessage() );
		} finally {
			remove_filter( 'update_post_metadata', $hold, 10 );
			remove_filter( 'add_post_metadata', $hold, 10 );
			remove_filter( 'update_attached_file', $point, 10 );
			remove_filter( 'image_make_intermediate_size', $track );
		}

		$own = [ $original, $attached ];

		foreach ( $before as $size ) {
			if ( ! empty( $size['file'] ) ) {
				$own[] = $dir . '/' . $size['file'];
			}
		}

		if ( ! is_array( $new ) || ! $new ) {
			foreach ( array_diff( array_unique( $made ), $own ) as $path ) {
				wp_delete_file( $path );
			}

			return $new instanceof WP_Error ? $new : new WP_Error( 'photopress_regenerate_failed', __( 'WordPress could not make this image\'s sizes.' ) );
		}

		// The sizes it had that are not made now (turned off) stay, as long
		// as their files do: WordPress deletes an image's files by its
		// metadata.
		foreach ( $before as $name => $size ) {
			if ( ! isset( $new['sizes'][ $name ] ) && ! empty( $size['file'] ) && file_exists( $dir . '/' . $size['file'] ) ) {
				$new['sizes'][ $name ] = $size;
			}
		}

		// Pointed where WordPress pointed it: the original, or its -scaled
		// copy when the original is over the threshold.
		if ( $attached !== $file ) {
			update_attached_file( $id, $file );
		}

		return $new;
	}

	/**
	 * wp_image_editors, which WordPress applies before it opens any image to
	 * edit (uploads, file replacements, the image editor, the job): the
	 * ImageMagick limits of limitImagick() set first. The editors are
	 * returned as they are.
	 */
	public static function limitEditors( $editors ) {

		self::limitImagick();

		return $editors;
	}

	/**
	 * ImageMagick uses every processor and as much memory as it likes by
	 * default: about all of a small server's, for each PHP worker making
	 * sizes at once. Its memory and memory map are capped, past which it
	 * uses disk, in a folder of uploads (temporaryDir()); in the job, one
	 * thread too, so a processor stays free for the site's visitors. The
	 * limits are ImageMagick's own, for this PHP process; PHP's memory_limit
	 * does not see ImageMagick's memory.
	 *
	 * @param bool $job Whether for the regenerate job.
	 */
	protected static function limitImagick( $job = false ) {

		if ( ! class_exists( 'Imagick' ) || ! is_callable( [ 'Imagick', 'setResourceLimit' ] ) ) {
			return;
		}

		/**
		 * Filters the limits ImageMagick works within while WordPress makes
		 * image sizes: memory and map in bytes, thread a number. One left out
		 * or not above 0 is left as ImageMagick has it.
		 *
		 * @param array $limits memory, map, and in the job thread.
		 * @param bool  $job    Whether for the regenerate job.
		 */
		$limits = (array) apply_filters( 'photopress_imagick_limits', [
			'memory' => 256 * 1024 * 1024,
			'map'    => 512 * 1024 * 1024,
		] + ( $job ? [ 'thread' => 1 ] : [] ), $job );

		foreach ( [
			'thread' => 'Imagick::RESOURCETYPE_THREAD',
			'memory' => 'Imagick::RESOURCETYPE_MEMORY',
			'map'    => 'Imagick::RESOURCETYPE_MAP',
		] as $name => $type ) {
			if ( defined( $type ) && (int) ( $limits[ $name ] ?? 0 ) > 0 ) {
				\Imagick::setResourceLimit( constant( $type ), (int) $limits[ $name ] );
			}
		}

		$dir = self::temporaryDir();

		if ( $dir && is_callable( [ 'Imagick', 'setRegistry' ] ) ) {
			\Imagick::setRegistry( 'temporary-path', $dir );
		}
	}

	/**
	 * Where ImageMagick puts what does not fit in its memory: a folder in
	 * uploads, which is on disk, rather than the system's temporary folder,
	 * which on many servers is in memory (tmpfs), and would put it back in
	 * memory. Closed to the web. Null if it cannot be made.
	 */
	protected static function temporaryDir() {

		$uploads = wp_upload_dir( null, false );

		if ( ! empty( $uploads['error'] ) || empty( $uploads['basedir'] ) ) {
			return null;
		}

		$dir = trailingslashit( $uploads['basedir'] ) . 'photopress-tmp';

		if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
			return null;
		}

		if ( ! file_exists( $dir . '/.htaccess' ) ) {
			@file_put_contents( $dir . '/.htaccess', "Require all denied\n" ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions
			@file_put_contents( $dir . '/index.html', '' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions
		}

		return wp_is_writable( $dir ) ? $dir : null;
	}

	/**
	 * When the job is done: announced. (A CDN's copies of the files are
	 * cleared on photopress_image_files_rewritten, done or cancelled.)
	 */
	public static function finished( $job ) {

		/**
		 * Fires when PhotoPress has made images' sizes again: their files
		 * changed under the same URLs.
		 *
		 * @param array $job The images.regenerate job, as Jobs::get() returns it.
		 */
		do_action( 'photopress_image_sizes_regenerated', $job );
	}

	public function registerOptions() {

		return [

			'quality' => [

				'default_value' => self::DEFAULT_QUALITY,
				'field'         => [
					'type'          => 'integer',
					'title'         => 'Image quality',
					'page_name'     => 'images',
					'section'       => 'general',
					'description'   => 'The quality JPEG and WebP sizes are saved at, out of 100.',
					'label_for'     => 'Image quality',
					'error_message' => '',
				],
			],

			'disabled_sizes' => [

				'default_value' => '',
				'field'         => [
					'type'          => 'comma_separated_list',
					'title'         => 'Sizes not made',
					'page_name'     => 'images',
					'section'       => 'general',
					'description'   => 'The registered image sizes WordPress does not make, by name.',
					'label_for'     => 'Sizes not made',
					'error_message' => '',
				],
			],
		];
	}

	public function registerSettingsPages() {

		return [

			'images' => [

				'parent_slug'         => 'photopress-core-base',
				'title'               => 'Image Sizes',
				'menu_title'          => 'Image Sizes',
				'required_capability' => 'manage_options',
				'menu_slug'           => 'photopress-images',
				'description'         => 'The image sizes WordPress makes and the quality it saves them at.',
				'sections'            => [
					'general' => [
						'id'          => 'general',
						'title'       => 'General',
						'description' => '',
					],
				],
				'noPhpRender'         => true,
			],
		];
	}
}
