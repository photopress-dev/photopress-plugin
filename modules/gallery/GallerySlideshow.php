<?php

namespace PhotoPress\modules\gallery;

defined( 'ABSPATH' ) || exit;

use WP_HTML_Tag_Processor;

/**
 * The Gallery Slideshow block: an inline slideshow of the images in a
 * core/gallery on the same page, chosen by the gallery's HTML anchor.
 *
 * The images are read from the post at render time, so the slideshow always
 * matches its gallery. The front end (src/frontend/gallery-slideshow.js) adds
 * the navigation, and makes a click on a gallery image show that image here.
 */
class GallerySlideshow {

	/**
	 * Slides beyond the first carry their image in data-src/data-srcset and
	 * are loaded by the script as they come near, rather than all at once.
	 */
	const PLACEHOLDER = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

	/**
	 * render_callback of photopress/gallery-slideshow.
	 */
	public static function render( $attributes, $content = '', $block = null ) {

		$post_id = ( $block && ! empty( $block->context['postId'] ) ) ? (int) $block->context['postId'] : (int) get_the_ID();
		$anchor  = (string) ( $attributes['galleryAnchor'] ?? '' );
		$post    = $post_id ? get_post( $post_id ) : null;

		if ( '' === $anchor || ! $post ) {
			return '';
		}

		$gallery = self::findGallery( parse_blocks( $post->post_content ), $anchor );
		$items   = $gallery ? self::slideItems( $gallery, $post_id ) : [];

		if ( ! $items ) {
			return '';
		}

		$size     = sanitize_key( $attributes['sizeSlug'] ?? 'large' ) ?: 'large';
		$captions = ! empty( $attributes['showCaptions'] );
		$slides   = '';
		$position = 0;

		foreach ( $items as $item ) {

			if ( isset( $item['video'] ) ) {

				$slide = self::videoSlide( $item['video'], $size, 0 === $position, $captions );

				if ( $slide ) {
					$slides .= $slide;
					$position++;
				}

				continue;
			}

			$id  = $item['id'];
			$img = wp_get_attachment_image( $id, $size, false, [
				'class'    => 'photopress-gallery-slideshow__image',
				'loading'  => 0 === $position ? 'eager' : false,
				'decoding' => 'async',
			] );

			if ( ! $img ) {
				continue;
			}

			$img = self::prepareImage( $img, 0 === $position );

			$caption = $captions ? wp_get_attachment_caption( $id ) : '';
			$caption = $caption ? '<figcaption class="photopress-gallery-slideshow__caption wp-element-caption">' . wp_kses_post( $caption ) . '</figcaption>' : '';

			$slides .= sprintf(
				'<figure class="photopress-gallery-slideshow__slide%s" data-id="%d" role="group" aria-roledescription="%s">%s%s</figure>',
				0 === $position ? ' is-current' : '',
				$id,
				esc_attr__( 'slide', 'photopress' ),
				$img,
				$caption
			);

			$position++;
		}

		if ( ! $position ) {
			return '';
		}

		$caption_side = in_array( $attributes['captionPosition'] ?? '', [ 'left', 'right' ], true ) ? $attributes['captionPosition'] : 'below';
		$caption_max  = (int) ( $attributes['captionMaxWidth'] ?? 75 );

		$wrapper = get_block_wrapper_attributes( [
			// photopress-gallery-slideshow: the markup the full-screen
			// slideshow shares (src/shared/slideshow.js).
			'class'                     => 'photopress-gallery-slideshow is-effect-' . ( 'fade' === ( $attributes['effect'] ?? '' ) ? 'fade' : 'slide' ) . ' has-captions-' . $caption_side,
			'style'                     => sprintf(
				'--pp-slideshow-offset:%dpx;--pp-slideshow-caption-padding:%dpx',
				max( 0, (int) ( $attributes['maxHeightOffset'] ?? 0 ) ),
				max( 0, (int) ( $attributes['captionPadding'] ?? 0 ) )
			) . ( $caption_max > 0 && $caption_max < 100 ? sprintf( ';--pp-slideshow-caption-max-width:%d%%', $caption_max ) : '' ),
			'data-gallery'              => $anchor,
			'data-autoplay'             => ! empty( $attributes['autoplay'] ) ? '1' : '0',
			'data-delay'                => (string) max( 1, (float) ( $attributes['delay'] ?? 3 ) ),
			'data-gallery-navigation'   => ! empty( $attributes['galleryNavigation'] ) ? '1' : '0',
			// The thumbnails' height; none without.
			'data-thumbnails'           => ! empty( $attributes['showThumbnails'] ) ? (string) max( 40, min( 300, (int) ( $attributes['thumbnailHeight'] ?? 100 ) ) ) : null,
			'data-scroll-behavior'      => 'smooth' === ( $attributes['scrollBehavior'] ?? '' ) ? 'smooth' : 'instant',
			'role'                      => 'region',
			'aria-roledescription'      => __( 'slideshow', 'photopress' ),
			'aria-label'                => __( 'Slideshow', 'photopress' ),
			'tabindex'                  => '0',
		] );

		$controls = sprintf(
			'<button type="button" class="photopress-gallery-slideshow__prev" aria-label="%s"></button>'
			. '<button type="button" class="photopress-gallery-slideshow__next" aria-label="%s"></button>'
			. '<button type="button" class="photopress-gallery-slideshow__return" aria-label="%s" hidden></button>'
			. '<p class="photopress-gallery-slideshow__status screen-reader-text" aria-live="polite"></p>',
			esc_attr__( 'Previous image', 'photopress' ),
			esc_attr__( 'Next image', 'photopress' ),
			esc_attr__( 'Return to gallery image', 'photopress' )
		);

		return sprintf( '<div %s><div class="photopress-gallery-slideshow__track">%s</div>%s</div>', $wrapper, $slides, $controls );
	}

	/**
	 * A slide for a video of the gallery: its poster image, at the size of
	 * the video, and a button that plays it in its place
	 * (src/shared/slideshow.js). Nothing of the video loads before the press.
	 *
	 * Without a poster set in the Video block, the video's featured image:
	 * WordPress makes one from the cover art a video file carries, when it
	 * is uploaded.
	 *
	 * @param array  $video    src, poster and attachment id, from videoOf().
	 * @param string $size     The image size of the slides, for the poster.
	 * @param bool   $is_first Whether it is the first slide.
	 * @param bool   $captions Whether slides show captions.
	 */
	private static function videoSlide( array $video, $size, $is_first, $captions ) {

		$src = esc_url( $video['src'] );

		if ( '' === $src ) {
			return '';
		}

		$id     = (int) $video['id'];
		$meta   = $id ? wp_get_attachment_metadata( $id ) : false;
		$sized  = ! empty( $meta['width'] ) && ! empty( $meta['height'] );
		$title  = $id ? get_the_title( $id ) : '';
		$label  = '' !== $title ? $title : __( 'Video', 'photopress' );
		$poster = '' !== $video['poster'] ? self::posterId( $video['poster'] ) : ( $id ? (int) get_post_thumbnail_id( $id ) : 0 );
		$img    = $poster ? wp_get_attachment_image( $poster, $size, false, [
			'class'    => 'photopress-gallery-slideshow__image',
			'alt'      => $label,
			'loading'  => $is_first ? 'eager' : false,
			'decoding' => 'async',
		] ) : '';

		// A poster from outside the Media Library, or none: blank.
		if ( ! $img ) {
			$img = sprintf(
				'<img class="photopress-gallery-slideshow__image" src="%s" width="1280" height="720" alt="%s" decoding="async">',
				'' !== $video['poster'] ? esc_url( $video['poster'] ) : self::PLACEHOLDER,
				esc_attr( $label )
			);
		}

		// The slide is the video's size and shape, as a video element is:
		// the poster is fit inside it (object-fit: contain), and its own size
		// only picks the file its srcset loads. Unknown, the poster's.
		if ( $sized ) {
			$p = new WP_HTML_Tag_Processor( $img );
			if ( $p->next_tag( 'img' ) ) {
				$p->set_attribute( 'width', (string) (int) $meta['width'] );
				$p->set_attribute( 'height', (string) (int) $meta['height'] );
				$img = $p->get_updated_html();
			}
		}

		$caption = ( $captions && $id ) ? wp_get_attachment_caption( $id ) : '';
		$caption = $caption ? '<figcaption class="photopress-gallery-slideshow__caption wp-element-caption">' . wp_kses_post( $caption ) . '</figcaption>' : '';

		return sprintf(
			'<figure class="photopress-gallery-slideshow__slide is-video%s" data-id="%d" data-video="%s" role="group" aria-roledescription="%s">%s<button type="button" class="photopress-gallery-slideshow__play" aria-label="%s"></button>%s</figure>',
			$is_first ? ' is-current' : '',
			$id,
			$src,
			esc_attr__( 'slide', 'photopress' ),
			self::prepareImage( $img, $is_first ),
			/* translators: %s: the video's title. */
			esc_attr( sprintf( __( 'Play video: %s', 'photopress' ), $label ) ),
			$caption
		);
	}

	/**
	 * The attachment a poster URL is the file of, or one of its sizes
	 * (name-1024x576.jpg), which attachment_url_to_postid() does not know;
	 * 0 for a poster from outside the Media Library.
	 */
	private static function posterId( $url ) {

		$id = attachment_url_to_postid( $url );

		if ( ! $id ) {
			$original = preg_replace( '/-\d+x\d+(\.[a-z0-9]+)$/i', '$1', $url );
			$id       = $original !== $url ? attachment_url_to_postid( $original ) : 0;
		}

		return (int) $id;
	}

	/**
	 * Fixes the image's shape with aspect-ratio, so slides size themselves
	 * before their image loads, and defers the image of every slide but the
	 * first.
	 */
	private static function prepareImage( $html, $is_first ) {

		$p = new WP_HTML_Tag_Processor( $html );

		if ( ! $p->next_tag( 'img' ) ) {
			return $html;
		}

		$width  = (int) $p->get_attribute( 'width' );
		$height = (int) $p->get_attribute( 'height' );

		if ( $width && $height ) {
			$p->set_attribute( 'style', sprintf( 'aspect-ratio:%d/%d', $width, $height ) );
		}

		if ( ! $is_first ) {

			foreach ( [ 'src', 'srcset' ] as $name ) {

				$value = $p->get_attribute( $name );

				if ( is_string( $value ) && '' !== $value ) {
					$p->set_attribute( 'data-' . $name, $value );
					$p->remove_attribute( $name );
				}
			}

			$p->set_attribute( 'src', self::PLACEHOLDER );
		}

		return $p->get_updated_html();
	}

	/**
	 * render_block_core/gallery: hides a gallery that a Gallery Slideshow
	 * block on the same post shows with "Hide the gallery" on. Done here,
	 * rather than by the slideshow, so it does not matter which of the two
	 * comes first; and in the markup, so the gallery never shows while the
	 * page loads.
	 */
	public static function hideSourceGallery( $content, $block ) {

		$anchor = self::anchorOf( $block );
		$post_id = (int) get_the_ID();

		if ( '' === $anchor || ! $post_id || ! in_array( $anchor, self::hiddenGalleries( $post_id ), true ) ) {
			return $content;
		}

		$p = new WP_HTML_Tag_Processor( $content );

		if ( ! $p->next_tag() ) {
			return $content;
		}

		// core/gallery sets display: flex, which overrides the hidden
		// attribute; the class carries a display: none.
		$p->set_attribute( 'hidden', true );
		$p->add_class( 'photopress-hidden-gallery' );

		return $p->get_updated_html();
	}

	/**
	 * render_block_core/gallery: a video in the gallery without a poster
	 * shows its featured image, as its slide does (videoSlide()). Without
	 * one, browsers show the video's first frame, or on iPhones nothing,
	 * until it plays. WordPress makes a video's featured image from the cover
	 * art in its file when it is uploaded. Only galleries' videos: a Video
	 * block elsewhere is left as it is.
	 */
	public static function addVideoPosters( $content, $block ) {

		$posters = [];

		foreach ( $block['innerBlocks'] ?? [] as $inner ) {

			if ( 'core/video' !== ( $inner['blockName'] ?? '' ) ) {
				continue;
			}

			$video = self::videoOf( $inner );

			// A Video block with no file has no video element to pair with.
			if ( '' === $video['src'] ) {
				continue;
			}

			$thumbnail = ( '' === $video['poster'] && $video['id'] ) ? (int) get_post_thumbnail_id( $video['id'] ) : 0;
			$posters[] = $thumbnail ? (string) wp_get_attachment_image_url( $thumbnail, 'large' ) : '';
		}

		if ( ! array_filter( $posters ) ) {
			return $content;
		}

		$p = new WP_HTML_Tag_Processor( $content );

		// The gallery's video elements are its Video blocks', in order.
		while ( $posters && $p->next_tag( 'video' ) ) {

			$poster = array_shift( $posters );

			if ( '' !== $poster && null === $p->get_attribute( 'poster' ) ) {
				$p->set_attribute( 'poster', esc_url( $poster ) );
			}
		}

		return $p->get_updated_html();
	}

	/**
	 * Anchors of the galleries that the post's Gallery Slideshow blocks hide.
	 *
	 * @return string[]
	 */
	public static function hiddenGalleries( $post_id ) {

		static $cache = [];

		if ( ! isset( $cache[ $post_id ] ) ) {

			$post = get_post( $post_id );
			$cache[ $post_id ] = ( $post && has_block( 'photopress/gallery-slideshow', $post ) )
				? self::collectHidden( parse_blocks( $post->post_content ) )
				: [];
		}

		return $cache[ $post_id ];
	}

	private static function collectHidden( array $blocks ) {

		$anchors = [];

		foreach ( $blocks as $block ) {

			if ( 'photopress/gallery-slideshow' === ( $block['blockName'] ?? '' ) && ! empty( $block['attrs']['hideGallery'] ) && ! empty( $block['attrs']['galleryAnchor'] ) ) {
				$anchors[] = (string) $block['attrs']['galleryAnchor'];
			}

			if ( ! empty( $block['innerBlocks'] ) ) {
				$anchors = array_merge( $anchors, self::collectHidden( $block['innerBlocks'] ) );
			}
		}

		return $anchors;
	}

	/**
	 * The core/gallery whose anchor is $anchor, at any depth.
	 *
	 * The anchor is not in the block comment: WordPress keeps it as the id
	 * attribute of the gallery's markup, so it is read from there.
	 */
	public static function findGallery( array $blocks, $anchor ) {

		foreach ( $blocks as $block ) {

			if ( 'core/gallery' === ( $block['blockName'] ?? '' ) && self::anchorOf( $block ) === $anchor ) {
				return $block;
			}

			if ( ! empty( $block['innerBlocks'] ) ) {

				$found = self::findGallery( $block['innerBlocks'], $anchor );

				if ( $found ) {
					return $found;
				}
			}
		}

		return null;
	}

	public static function anchorOf( array $block ) {

		if ( ! empty( $block['attrs']['anchor'] ) ) {
			return (string) $block['attrs']['anchor'];
		}

		$p = new WP_HTML_Tag_Processor( (string) ( $block['innerHTML'] ?? '' ) );

		return $p->next_tag() ? (string) $p->get_attribute( 'id' ) : '';
	}

	/**
	 * What a gallery's slides show, in gallery order: ['id' => image id] for
	 * an image, ['video' => videoOf()] for a video. A dynamic gallery, and
	 * one from before WordPress 5.9, holds only images.
	 *
	 * @param array $gallery The parsed core/gallery block.
	 * @param int   $post_id The post it is in, for a dynamic gallery.
	 * @return array[]
	 */
	public static function slideItems( array $gallery, $post_id = 0 ) {

		$has_video = false;

		foreach ( $gallery['innerBlocks'] ?? [] as $block ) {
			$has_video = $has_video || 'core/video' === ( $block['blockName'] ?? '' );
		}

		if ( ! $has_video || ! empty( $gallery['attrs']['dynamicContent'] ) ) {
			return array_map( fn( $id ) => [ 'id' => $id ], self::imageIds( $gallery, $post_id ) );
		}

		$items = [];
		$seen  = [];

		foreach ( $gallery['innerBlocks'] as $block ) {

			$name = $block['blockName'] ?? '';

			if ( 'core/image' === $name && ! empty( $block['attrs']['id'] ) && ! isset( $seen[ (int) $block['attrs']['id'] ] ) ) {
				$seen[ (int) $block['attrs']['id'] ] = true;
				$items[] = [ 'id' => (int) $block['attrs']['id'] ];
			} elseif ( 'core/video' === $name ) {
				$video = self::videoOf( $block );
				if ( '' !== $video['src'] ) {
					$items[] = [ 'video' => $video ];
				}
			}
		}

		return $items;
	}

	/**
	 * A Video block's file, poster and attachment id. The Video block keeps
	 * its src and poster in its markup, not its comment.
	 *
	 * @return array{src: string, poster: string, id: int}
	 */
	public static function videoOf( array $block ) {

		$p = new WP_HTML_Tag_Processor( (string) ( $block['innerHTML'] ?? '' ) );
		$found = $p->next_tag( 'video' );

		return [
			'src'    => $found ? (string) $p->get_attribute( 'src' ) : '',
			'poster' => $found ? (string) $p->get_attribute( 'poster' ) : '',
			'id'     => (int) ( $block['attrs']['id'] ?? 0 ),
		];
	}

	/**
	 * Attachment ids of a gallery's images, in gallery order.
	 *
	 * A dynamic gallery (WordPress 7.1) keeps no images in the post; core
	 * resolves its source when it renders, and is asked the same way here.
	 *
	 * @param array $gallery The parsed core/gallery block.
	 * @param int   $post_id The post it is in, for a dynamic gallery.
	 * @return int[]
	 */
	public static function imageIds( array $gallery, $post_id = 0 ) {

		if ( ! empty( $gallery['attrs']['dynamicContent'] ) ) {

			if ( ! $post_id || ! function_exists( 'block_core_gallery_resolve_dynamic_source' ) ) {
				return [];
			}

			// Core reads the post from the block's context.
			$block = (object) [ 'context' => [ 'postId' => (int) $post_id ] ];

			return array_values( array_unique( array_filter( array_map( 'intval', (array) block_core_gallery_resolve_dynamic_source( $gallery['attrs']['dynamicContent'], $block ) ) ) ) );
		}

		$ids = [];

		foreach ( $gallery['innerBlocks'] ?? [] as $image ) {

			if ( 'core/image' === ( $image['blockName'] ?? '' ) && ! empty( $image['attrs']['id'] ) ) {
				$ids[] = (int) $image['attrs']['id'];
			}
		}

		// Galleries from before WordPress 5.9 list their images in ids.
		if ( ! $ids && ! empty( $gallery['attrs']['ids'] ) ) {
			$ids = array_map( 'intval', (array) $gallery['attrs']['ids'] );
		}

		return array_values( array_unique( array_filter( $ids ) ) );
	}
}
