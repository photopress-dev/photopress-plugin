<?php

namespace PhotoPress\Tests;

use Brain\Monkey\Functions;
use PhotoPress\modules\gallery\GallerySlideshow;

final class GallerySlideshowTest extends TestCase {

	/**
	 * A post with an anchored gallery of three images (as WordPress saves
	 * it: the anchor only in the markup) inside a group, and the slideshow.
	 */
	private const CONTENT = '<!-- wp:group --><div class="wp-block-group">'
		. '<!-- wp:gallery {"linkTo":"none"} --><figure class="wp-block-gallery has-nested-images" id="main-gallery">'
		. '<!-- wp:image {"id":10} --><figure class="wp-block-image"><img src="a.jpg" class="wp-image-10"/></figure><!-- /wp:image -->'
		. '<!-- wp:image {"id":11} --><figure class="wp-block-image"><img src="b.jpg" class="wp-image-11"/></figure><!-- /wp:image -->'
		. '<!-- wp:image {"id":12} --><figure class="wp-block-image"><img src="c.jpg" class="wp-image-12"/></figure><!-- /wp:image -->'
		. '</figure><!-- /wp:gallery -->'
		. '</div><!-- /wp:group -->';

	protected function setUp(): void {

		parent::setUp();

		Functions\stubs( [
			'parse_blocks'               => static fn( $content ) => ( new \WP_Block_Parser() )->parse( $content ),
			'get_post'                   => static fn( $id ) => 5 === $id ? (object) [ 'ID' => 5, 'post_content' => self::CONTENT ] : null,
			'get_the_ID'                 => 0,
			'sanitize_key'               => static fn( $key ) => strtolower( preg_replace( '/[^a-z0-9_\-]/i', '', $key ) ),
			'esc_attr__'                 => static fn( $text ) => $text,
			'wp_kses_post'               => static fn( $html ) => $html,
			'wp_get_attachment_caption'  => static fn( $id ) => 11 === $id ? 'Bob at the lake' : '',
			'wp_get_attachment_image'    => static fn( $id, $size, $icon, $attr ) => sprintf(
				'<img width="1200" height="800" src="img-%1$d-%2$s.jpg" srcset="img-%1$d-%2$s.jpg 1200w" class="%3$s" loading="%4$s"/>',
				$id, $size, $attr['class'], $attr['loading'] ?: 'lazy'
			),
			'get_block_wrapper_attributes' => static function ( $extra ) {
				$out = 'class="wp-block-photopress-gallery-slideshow ' . $extra['class'] . '"';
				unset( $extra['class'] );
				foreach ( $extra as $name => $value ) {
					// As WordPress: values that are not strings or numbers are left out.
					if ( is_scalar( $value ) && ! is_bool( $value ) ) {
						$out .= sprintf( ' %s="%s"', $name, htmlspecialchars( (string) $value, ENT_QUOTES ) );
					}
				}
				return $out;
			},
		] );
	}

	private function render( array $attributes ): string {

		$block = (object) [ 'context' => [ 'postId' => 5 ] ];

		return GallerySlideshow::render( $attributes + [ 'galleryAnchor' => 'main-gallery', 'showCaptions' => true, 'galleryNavigation' => true ], '', $block );
	}

	public function test_slides_follow_the_gallery_found_by_its_markup_anchor(): void {

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'maxHeightOffset' => 150, 'scrollBehavior' => 'smooth' ] ) );

		$p->next_tag();
		$this->assertTrue( $p->has_class( 'is-effect-slide' ) );
		$this->assertSame( 'main-gallery', $p->get_attribute( 'data-gallery' ) );
		$this->assertSame( '1', $p->get_attribute( 'data-gallery-navigation' ) );
		$this->assertSame( 'smooth', $p->get_attribute( 'data-scroll-behavior' ) );
		$this->assertSame( '--pp-slideshow-offset:150px;--pp-slideshow-caption-padding:0px;--pp-slideshow-caption-max-width:75%', $p->get_attribute( 'style' ) );
		$this->assertTrue( $p->has_class( 'has-captions-below' ) );

		$ids = [];
		while ( $p->next_tag( [ 'class_name' => 'photopress-gallery-slideshow__slide' ] ) ) {
			$ids[] = $p->get_attribute( 'data-id' );
		}
		$this->assertSame( [ '10', '11', '12' ], $ids );
	}

	public function test_the_markup_the_full_screen_slideshow_shares_and_thumbnails_when_on(): void {

		$p = new \WP_HTML_Tag_Processor( $this->render( [] ) );
		$p->next_tag();
		$this->assertTrue( $p->has_class( 'photopress-gallery-slideshow' ) );
		$this->assertNull( $p->get_attribute( 'data-thumbnails' ), 'off by default' );

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'showThumbnails' => true, 'thumbnailHeight' => 80 ] ) );
		$p->next_tag();
		$this->assertSame( '80', $p->get_attribute( 'data-thumbnails' ) );

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'showThumbnails' => true, 'thumbnailHeight' => 5000 ] ) );
		$p->next_tag();
		$this->assertSame( '300', $p->get_attribute( 'data-thumbnails' ), 'no taller than 300' );
	}

	public function test_only_the_first_slide_loads_its_image(): void {

		$p = new \WP_HTML_Tag_Processor( $this->render( [] ) );

		$p->next_tag( 'img' );
		$this->assertSame( 'img-10-large.jpg', $p->get_attribute( 'src' ) );
		$this->assertSame( 'eager', $p->get_attribute( 'loading' ) );
		$this->assertSame( 'aspect-ratio:1200/800', $p->get_attribute( 'style' ) );

		$p->next_tag( 'img' );
		$this->assertSame( GallerySlideshow::PLACEHOLDER, $p->get_attribute( 'src' ) );
		$this->assertSame( 'img-11-large.jpg', $p->get_attribute( 'data-src' ) );
		$this->assertSame( 'img-11-large.jpg 1200w', $p->get_attribute( 'data-srcset' ) );
		$this->assertNull( $p->get_attribute( 'srcset' ) );
	}

	public function test_captions_and_controls(): void {

		$html = $this->render( [] );

		$this->assertSame( 1, substr_count( $html, '<figcaption' ) );
		$this->assertStringContainsString( 'Bob at the lake</figcaption>', $html );
		$this->assertStringContainsString( 'class="photopress-gallery-slideshow__return" aria-label="Return to gallery image" hidden', $html );

		$this->assertStringNotContainsString( '<figcaption', $this->render( [ 'showCaptions' => false ] ) );
	}

	public function test_caption_position_and_padding(): void {

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'captionPosition' => 'left', 'captionPadding' => 20 ] ) );
		$p->next_tag();
		$this->assertTrue( $p->has_class( 'has-captions-left' ) );
		$this->assertStringContainsString( '--pp-slideshow-caption-padding:20px', $p->get_attribute( 'style' ) );

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'captionPosition' => 'top" onclick="x', 'captionPadding' => -4 ] ) );
		$p->next_tag();
		$this->assertTrue( $p->has_class( 'has-captions-below' ), 'an unknown position is below' );
		$this->assertStringContainsString( '--pp-slideshow-caption-padding:0px', $p->get_attribute( 'style' ) );
	}

	public function test_caption_max_width_75_percent_unless_set(): void {

		$style = function ( array $attributes ) {
			$p = new \WP_HTML_Tag_Processor( $this->render( $attributes ) );
			$p->next_tag();
			return $p->get_attribute( 'style' );
		};

		$this->assertStringContainsString( '--pp-slideshow-caption-max-width:60%', $style( [ 'captionMaxWidth' => 60 ] ) );
		$this->assertStringContainsString( '--pp-slideshow-caption-max-width:75%', $style( [] ), 'the default' );
		$this->assertStringNotContainsString( 'caption-max-width', $style( [ 'captionMaxWidth' => 0 ] ), '0 is no limit' );
		$this->assertStringNotContainsString( 'caption-max-width', $style( [ 'captionMaxWidth' => 100 ] ), '100% is no limit' );
		$this->assertStringNotContainsString( 'caption-max-width', $style( [ 'captionMaxWidth' => -50 ] ) );
	}

	public function test_hide_the_gallery_hides_only_the_galleries_it_names(): void {

		// Post 6: the slideshow after the gallery it hides, in a column, and
		// a second slideshow, with the option off, on another gallery.
		$content = self::CONTENT
			. '<!-- wp:gallery --><figure class="wp-block-gallery" id="other"></figure><!-- /wp:gallery -->'
			. '<!-- wp:columns --><div class="wp-block-columns"><!-- wp:column --><div class="wp-block-column">'
			. '<!-- wp:photopress/gallery-slideshow {"galleryAnchor":"main-gallery","hideGallery":true} /-->'
			. '</div><!-- /wp:column --></div><!-- /wp:columns -->'
			. '<!-- wp:photopress/gallery-slideshow {"galleryAnchor":"other"} /-->';

		Functions\when( 'get_the_ID' )->justReturn( 6 );
		Functions\when( 'get_post' )->alias( static fn( $id ) => (object) [ 'ID' => $id, 'post_content' => 6 === $id ? $content : '' ] );
		Functions\when( 'has_block' )->alias( static fn( $name, $post ) => str_contains( $post->post_content, 'wp:' . $name ) );

		$main = '<figure class="wp-block-gallery has-nested-images" id="main-gallery"><figure class="wp-block-image"></figure></figure>';
		$out = GallerySlideshow::hideSourceGallery( $main, [ 'blockName' => 'core/gallery', 'attrs' => [], 'innerHTML' => $main ] );

		$p = new \WP_HTML_Tag_Processor( $out );
		$p->next_tag();
		$this->assertTrue( $p->get_attribute( 'hidden' ) );
		$this->assertTrue( $p->has_class( 'photopress-hidden-gallery' ) );

		$other = '<figure class="wp-block-gallery" id="other"></figure>';
		$this->assertSame( $other, GallerySlideshow::hideSourceGallery( $other, [ 'blockName' => 'core/gallery', 'attrs' => [], 'innerHTML' => $other ] ), 'its slideshow does not hide it' );

		$plain = '<figure class="wp-block-gallery"></figure>';
		$this->assertSame( $plain, GallerySlideshow::hideSourceGallery( $plain, [ 'blockName' => 'core/gallery', 'attrs' => [], 'innerHTML' => $plain ] ), 'no anchor' );
	}

	public function test_nothing_without_a_matching_gallery(): void {

		$this->assertSame( '', $this->render( [ 'galleryAnchor' => 'other' ] ) );
		$this->assertSame( '', $this->render( [ 'galleryAnchor' => '' ] ) );
	}

	public function test_galleries_from_before_5_9_list_their_ids(): void {

		$this->assertSame( [ 3, 4 ], GallerySlideshow::imageIds( [ 'attrs' => [ 'ids' => [ '3', 4, 3 ] ], 'innerBlocks' => [] ] ) );
	}

	/**
	 * The gallery of CONTENT with a video between its first two images, as
	 * the Video block saves it: src and poster in the markup.
	 */
	private function renderWithVideo( string $poster_url, int $poster_id ): string {

		$content = str_replace(
			'<!-- wp:image {"id":11} -->',
			'<!-- wp:video {"id":30} --><figure class="wp-block-video"><video controls' . ( '' !== $poster_url ? ' poster="' . $poster_url . '"' : '' ) . ' src="https://cdn.example/trailer.mp4"></video></figure><!-- /wp:video --><!-- wp:image {"id":11} -->',
			self::CONTENT
		);

		Functions\when( 'get_post' )->alias( static fn( $id ) => 5 === $id ? (object) [ 'ID' => 5, 'post_content' => $content ] : null );
		Functions\when( 'attachment_url_to_postid' )->alias( static fn( $url ) => $poster_url === $url ? $poster_id : 0 );
		Functions\when( 'get_the_title' )->alias( static fn( $id ) => 30 === $id ? 'Trailer' : '' );
		Functions\when( 'wp_get_attachment_metadata' )->alias( static fn( $id ) => 30 === $id ? [ 'width' => 1280, 'height' => 720 ] : false );
		Functions\when( 'get_post_thumbnail_id' )->justReturn( 0 );

		return $this->render( [] );
	}

	public function test_a_video_is_a_slide_of_its_poster_with_a_play_button(): void {

		$p = new \WP_HTML_Tag_Processor( $this->renderWithVideo( 'https://cdn.example/poster.jpg', 40 ) );

		$slides = [];
		while ( $p->next_tag( [ 'class_name' => 'photopress-gallery-slideshow__slide' ] ) ) {
			$slides[] = $p->get_attribute( 'data-id' ) . ( $p->has_class( 'is-video' ) ? ' video' : '' );
			if ( $p->has_class( 'is-video' ) ) {
				$this->assertSame( 'https://cdn.example/trailer.mp4', $p->get_attribute( 'data-video' ) );
				$p->next_tag( 'img' );
				// The poster from the Media Library, with its srcset, deferred
				// as every slide's image but the first.
				$this->assertSame( 'img-40-large.jpg', $p->get_attribute( 'data-src' ) );
				// The poster is 1200x800; the slide is the video's 1280x720.
				$this->assertSame( '1280', $p->get_attribute( 'width' ) );
				$this->assertSame( 'aspect-ratio:1280/720', $p->get_attribute( 'style' ) );
				$p->next_tag( 'button' );
				$this->assertTrue( $p->has_class( 'photopress-gallery-slideshow__play' ) );
				$this->assertSame( 'Play video: Trailer', $p->get_attribute( 'aria-label' ) );
			}
		}

		$this->assertSame( [ '10', '30 video', '11', '12' ], $slides );
	}

	public function test_a_poster_from_outside_the_media_library_keeps_the_video_shape(): void {

		$p = new \WP_HTML_Tag_Processor( $this->renderWithVideo( 'https://elsewhere.example/poster.jpg', 0 ) );

		$p->next_tag( [ 'class_name' => 'is-video' ] );
		$p->next_tag( 'img' );

		$this->assertSame( 'https://elsewhere.example/poster.jpg', $p->get_attribute( 'data-src' ) );
		$this->assertSame( '1280', $p->get_attribute( 'width' ) );
		$this->assertSame( '720', $p->get_attribute( 'height' ) );
		$this->assertSame( 'aspect-ratio:1280/720', $p->get_attribute( 'style' ) );
		$this->assertSame( 'Trailer', $p->get_attribute( 'alt' ) );
	}

	public function test_a_gallery_without_videos_has_image_slides_only(): void {

		$items = GallerySlideshow::slideItems( ( new \WP_Block_Parser() )->parse( self::CONTENT )[0]['innerBlocks'][0] );

		$this->assertSame( [ [ 'id' => 10 ], [ 'id' => 11 ], [ 'id' => 12 ] ], $items );
	}

	public function test_a_poster_of_one_of_its_image_sizes_is_found(): void {

		// Only the original file's URL is known to WordPress.
		$this->renderWithVideo( 'https://cdn.example/poster-1024x576.jpg', 0 );
		Functions\when( 'attachment_url_to_postid' )->alias( static fn( $url ) => 'https://cdn.example/poster.jpg' === $url ? 40 : 0 );
		$p = new \WP_HTML_Tag_Processor( $this->render( [] ) );

		$p->next_tag( [ 'class_name' => 'is-video' ] );
		$p->next_tag( 'img' );
		$this->assertSame( 'img-40-large.jpg', $p->get_attribute( 'data-src' ) );
	}

	public function test_without_a_poster_the_video_shows_its_featured_image_or_a_blank_frame(): void {

		// The cover art WordPress took from the file on upload.
		$this->renderWithVideo( '', 0 );
		Functions\when( 'get_post_thumbnail_id' )->alias( static fn( $id ) => 30 === $id ? 41 : 0 );
		$p = new \WP_HTML_Tag_Processor( $this->render( [] ) );

		$p->next_tag( [ 'class_name' => 'is-video' ] );
		$p->next_tag( 'img' );
		$this->assertSame( 'img-41-large.jpg', $p->get_attribute( 'data-src' ) );

		// None: a frame of the video's shape.
		Functions\when( 'get_post_thumbnail_id' )->justReturn( 0 );
		$p = new \WP_HTML_Tag_Processor( $this->render( [] ) );

		$p->next_tag( [ 'class_name' => 'is-video' ] );
		$p->next_tag( 'img' );
		$this->assertStringStartsWith( 'data:image/gif', $p->get_attribute( 'data-src' ) );
		$this->assertSame( '1280', $p->get_attribute( 'width' ) );
	}

	public function test_a_gallery_video_without_a_poster_gets_its_featured_image(): void {

		Functions\when( 'get_post_thumbnail_id' )->alias( static fn( $id ) => 30 === $id ? 41 : 0 );
		Functions\when( 'wp_get_attachment_image_url' )->alias( static fn( $id, $size ) => "https://cdn.example/img-$id-$size.jpg" );

		$video   = static fn( $id, $poster = '' ) => [ 'blockName' => 'core/video', 'attrs' => [ 'id' => $id ], 'innerHTML' => '<figure class="wp-block-video"><video controls' . ( $poster ? ' poster="' . $poster . '"' : '' ) . ' src="v.mp4"></video></figure>' ];
		$block   = [ 'blockName' => 'core/gallery', 'innerBlocks' => [ [ 'blockName' => 'core/image', 'attrs' => [ 'id' => 10 ] ], $video( 31 ), $video( 30 ), $video( 30, 'set.jpg' ) ] ];
		$content = '<figure class="wp-block-gallery"><figure class="wp-block-image"><img src="a.jpg"/></figure>'
			. '<figure class="wp-block-video"><video controls src="v.mp4"></video></figure>'
			. '<figure class="wp-block-video"><video controls src="v.mp4"></video></figure>'
			. '<figure class="wp-block-video"><video controls poster="set.jpg" src="v.mp4"></video></figure></figure>';

		$p = new \WP_HTML_Tag_Processor( GallerySlideshow::addVideoPosters( $content, $block ) );
		$posters = [];
		while ( $p->next_tag( 'video' ) ) {
			$posters[] = $p->get_attribute( 'poster' );
		}

		// No featured image; one; a poster set in the block, kept.
		$this->assertSame( [ null, 'https://cdn.example/img-41-large.jpg', 'set.jpg' ], $posters );

		// A gallery without one to add is returned as it was.
		$this->assertSame( $content, GallerySlideshow::addVideoPosters( $content, [ 'innerBlocks' => [ $video( 31 ) ] ] ) );
	}

	public function test_a_video_block_with_no_file_does_not_shift_the_posters(): void {

		Functions\when( 'get_post_thumbnail_id' )->alias( static fn( $id ) => [ 30 => 41, 32 => 42 ][ $id ] ?? 0 );
		Functions\when( 'wp_get_attachment_image_url' )->alias( static fn( $id, $size ) => "https://cdn.example/img-$id-$size.jpg" );

		// An attachment id but no file yet: no video element.
		$empty   = [ 'blockName' => 'core/video', 'attrs' => [ 'id' => 32 ], 'innerHTML' => '<figure class="wp-block-video"></figure>' ];
		$video   = [ 'blockName' => 'core/video', 'attrs' => [ 'id' => 30 ], 'innerHTML' => '<figure class="wp-block-video"><video controls src="v.mp4"></video></figure>' ];
		$content = '<figure class="wp-block-gallery"><figure class="wp-block-video"></figure>'
			. '<figure class="wp-block-video"><video controls src="v.mp4"></video></figure></figure>';

		$p = new \WP_HTML_Tag_Processor( GallerySlideshow::addVideoPosters( $content, [ 'innerBlocks' => [ $empty, $video ] ] ) );
		$p->next_tag( 'video' );

		$this->assertSame( 'https://cdn.example/img-41-large.jpg', $p->get_attribute( 'poster' ) );
	}
}
