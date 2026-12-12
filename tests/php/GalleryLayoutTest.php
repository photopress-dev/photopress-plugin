<?php

namespace PhotoPress\Tests;

use Brain\Monkey\Functions;
use PhotoPress\modules\gallery\gallery;

final class GalleryLayoutTest extends TestCase {

	/**
	 * A rendered core/gallery as WordPress produces it, after the metadata
	 * module has added its attributes to the images.
	 */
	private const GALLERY = '<figure class="wp-block-gallery has-nested-images columns-default is-cropped wp-block-gallery-1 is-layout-flex">'
		. '<figure class="wp-block-image size-large"><img data-id="10" data-aspectratio="0.75" src="a.jpg" alt="" class="wp-image-10"/><figcaption class="wp-element-caption">One</figcaption></figure>'
		. '<figure class="wp-block-image size-large"><img src="b.jpg" alt="" class="wp-image-11"/></figure>'
		. '<figcaption class="blocks-gallery-caption wp-element-caption">Gallery caption</figcaption></figure>';

	private function render( array $attributes, string $html = self::GALLERY ): string {

		$module = ( new \ReflectionClass( gallery::class ) )->newInstanceWithoutConstructor();
		$instance = (object) [ 'attributes' => $attributes + [ 'photopressColumnWidth' => 300, 'photopressRowHeight' => 300, 'photopressSlideshow' => false ] ];

		return $module->renderGalleryLayout( $html, [ 'blockName' => 'core/gallery', 'attrs' => $attributes ], $instance );
	}

	protected function setUp(): void {

		parent::setUp();

		Functions\stubs( [
			'plugins_url' => static fn( $path = '' ) => 'https://example.test/wp-content/plugins/photopress/' . $path,
			// Attachment 11 has no data-aspectratio; its ratio comes from here.
			'wp_get_attachment_metadata' => static fn( $id ) => 11 === $id ? [ 'width' => 1000, 'height' => 500 ] : false,
			'is_feed'                    => false,
			'wp_get_inline_script_tag'   => static fn( $code ) => '<script>' . $code . '</script>',
		] );
	}

	public function test_a_gallery_without_photopress_options_is_untouched(): void {

		Functions\expect( 'wp_enqueue_style' )->never();

		$this->assertSame( self::GALLERY, $this->render( [] ) );
		$this->assertSame( self::GALLERY, $this->render( [ 'photopressLayout' => 'carousel' ] ) );
	}

	public function test_a_photopress_layout_applies_only_on_the_core_layout_it_is_drawn_on(): void {

		foreach ( [ [], [ 'layout' => [ 'type' => 'flex' ] ], [ 'layout' => [] ], [ 'layout' => 'flex' ] ] as $core ) {
			$this->assertSame( 'masonry', gallery::layoutOf( [ 'photopressLayout' => 'masonry' ] + $core ), wp_json_encode( $core ) );
		}

		// Switched to WordPress 7.2's Gallery Grid, or any other core layout:
		// the attribute is kept, the gallery is in core's layout.
		foreach ( [ 'grid', 'constrained', 'some-future-layout' ] as $type ) {
			$this->assertSame( '', gallery::layoutOf( [ 'photopressLayout' => 'masonry', 'layout' => [ 'type' => $type ] ] ), $type );
		}

		$this->assertSame( '', gallery::layoutOf( [ 'photopressLayout' => 'carousel' ] ) );
		$this->assertSame( '', gallery::layoutOf( [ 'photopressLayout' => [ 'masonry' ] ] ) );
	}

	public function test_a_gallery_switched_to_a_core_grid_is_left_to_core(): void {

		Functions\expect( 'wp_enqueue_style' )->never();

		$grid = str_replace( 'columns-default is-cropped wp-block-gallery-1 is-layout-flex', 'is-layout-grid', self::GALLERY );

		$this->assertSame( $grid, $this->render( [ 'photopressLayout' => 'masonry', 'layout' => [ 'type' => 'grid', 'columnCount' => 3 ] ], $grid ) );
	}

	/** The sizes attribute of each image in the rendered gallery. */
	private static function sizesOf( string $html ): array {

		$p = new \WP_HTML_Tag_Processor( $html );
		$sizes = [];

		while ( $p->next_tag( 'img' ) ) {
			$sizes[] = $p->get_attribute( 'sizes' );
		}

		return $sizes;
	}

	public function test_each_image_is_sized_for_its_layout(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn( null );
		Functions\when( 'wp_enqueue_script' )->justReturn( null );

		// Masonry: the column width. Rows and mosaic: the image's shape at
		// the row height (image 10 is 3:4, image 11 2:1).
		$this->assertSame( [ '(max-width: 400px) 100vw, 400px', '(max-width: 400px) 100vw, 400px' ], self::sizesOf( $this->render( [ 'photopressLayout' => 'masonry', 'photopressColumnWidth' => 400 ] ) ) );
		$this->assertSame( [ '(max-width: 188px) 100vw, 188px', '(max-width: 500px) 100vw, 500px' ], self::sizesOf( $this->render( [ 'photopressLayout' => 'rows', 'photopressRowHeight' => 250 ] ) ) );
		$this->assertSame( [ '(max-width: 225px) 100vw, 225px', '(max-width: 600px) 100vw, 600px' ], self::sizesOf( $this->render( [ 'photopressLayout' => 'mosaic' ] ) ) );

		// The slideshow alone leaves them to WordPress.
		$this->assertSame( [ null, null ], self::sizesOf( $this->render( [ 'photopressSlideshow' => true ] ) ) );
	}

	public function test_classes_variables_and_per_image_hooks(): void {

		Functions\expect( 'wp_enqueue_style' )->never();
		Functions\expect( 'wp_enqueue_script' )->once();

		$out = $this->render( [ 'photopressLayout' => 'mosaic', 'photopressRowHeight' => 250 ] );
		$p = new \WP_HTML_Tag_Processor( $out );

		$p->next_tag( 'figure' );
		$this->assertTrue( $p->has_class( 'photopress-layout' ) );
		$this->assertTrue( $p->has_class( 'photopress-layout-mosaic' ) );
		$this->assertStringContainsString( '--pp-row-height:250px', $p->get_attribute( 'style' ) );
		$this->assertSame( '250', $p->get_attribute( 'data-pp-row-height' ) );

		$p->next_tag( 'figure' );
		$this->assertTrue( $p->has_class( 'photopress-gallery-item' ) );
		$this->assertSame( '0', $p->get_attribute( 'data-position' ) );
		$this->assertSame( '10', $p->get_attribute( 'data-id' ) );
		$this->assertSame( '--pp-ar:0.7500', $p->get_attribute( 'style' ), 'from data-aspectratio' );
		$p->next_tag( 'img' );
		$this->assertSame( '0', $p->get_attribute( 'data-position' ) );

		$p->next_tag( 'figure' );
		$this->assertSame( '1', $p->get_attribute( 'data-position' ) );
		$this->assertSame( '--pp-ar:2.0000', $p->get_attribute( 'style' ), 'from the attachment size' );

		$this->assertStringContainsString( 'Gallery caption', $out );
	}

	public function test_slideshow_without_a_layout_prepares_the_images_only(): void {

		Functions\expect( 'wp_enqueue_style' )->never();
		Functions\expect( 'wp_enqueue_script' )->never();

		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'photopressSlideshow' => true ] ) );

		$p->next_tag( 'figure' );
		$this->assertFalse( $p->has_class( 'photopress-layout' ) );
		$this->assertNull( $p->get_attribute( 'data-pp-column-width' ) );

		$p->next_tag( 'figure' );
		$this->assertTrue( $p->has_class( 'photopress-gallery-item' ) );
		$this->assertSame( '10', $p->get_attribute( 'data-id' ) );
		$p->next_tag( 'img' );
		$this->assertSame( '0', $p->get_attribute( 'data-position' ) );
	}

	public function test_hide_captions_marks_the_gallery_and_keeps_the_captions(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();

		$out = $this->render( [ 'photopressHideCaptions' => true ] );
		$p = new \WP_HTML_Tag_Processor( $out );

		$p->next_tag( 'figure' );
		$this->assertTrue( $p->has_class( 'photopress-hide-captions' ) );
		$p->next_tag( 'figure' );
		$this->assertFalse( $p->has_class( 'photopress-gallery-item' ), 'no slideshow, no item hooks' );
		$this->assertStringContainsString( '<figcaption class="wp-element-caption">One</figcaption>', $out );
	}

	/** The gallery's classes, from the rendered HTML. */
	private static function galleryClasses( string $html ): string {

		$p = new \WP_HTML_Tag_Processor( $html );
		$p->next_tag( 'figure' );

		return (string) $p->get_attribute( 'class' );
	}

	public function test_each_caption_style_marks_the_gallery(): void {

		$this->assertStringContainsString( ' photopress-captions-below', self::galleryClasses( $this->render( [ 'photopressCaptionStyle' => 'below' ] ) ) );
		$this->assertStringContainsString( ' photopress-captions-hover', self::galleryClasses( $this->render( [ 'photopressCaptionStyle' => 'hover' ] ) ) );

		$hidden = $this->render( [ 'photopressCaptionStyle' => 'hidden' ] );
		$this->assertStringContainsString( ' photopress-hide-captions', self::galleryClasses( $hidden ) );
		$this->assertStringContainsString( '<figcaption class="wp-element-caption">One</figcaption>', $hidden, 'hidden, not taken out' );
	}

	public function test_galleries_without_a_caption_style_have_the_gallery_tabs(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();
		\pp_api::$options['core/gallery/caption_style'] = 'below';

		$this->assertStringContainsString( 'photopress-captions-below', self::galleryClasses( $this->render( [] ) ) );
		$this->assertStringContainsString( 'photopress-captions-below', self::galleryClasses( $this->render( [ 'photopressCaptionStyle' => 'tooltip' ] ) ), 'one it does not know' );
		$this->assertStringContainsString( 'photopress-hide-captions', self::galleryClasses( $this->render( [ 'photopressHideCaptions' => true ] ) ), 'the Hide captions switch' );
		$this->assertSame( self::GALLERY, $this->render( [ 'photopressCaptionStyle' => 'theme', 'photopressHideCaptions' => true ] ), 'its own, over the switch' );

		\pp_api::$options['core/gallery/caption_style'] = 'sideways';
		$this->assertSame( 'theme', gallery::defaultCaptionStyle() );
	}

	public function test_photopress_stylesheet_is_loaded_with_every_gallery(): void {

		// WordPress loads a stylesheet only for the blocks it belongs to, and
		// PhotoPress's galleries are core's: the stylesheet goes with
		// core/gallery, so a gallery PhotoPress fills (a Taxonomy Gallery) or
		// gives file names and titles has it, however it was rendered.
		Functions\expect( 'wp_enqueue_block_style' )->once()->with( 'core/gallery', [ 'handle' => 'photopress-frontend' ] );
		gallery::loadStylesheetWithGallery();

		Functions\expect( 'wp_enqueue_style' )->never();
		$this->assertSame( self::GALLERY, $this->render( [ 'photopressDetails' => true ] ), 'nothing for the rendering to add' );
	}

	public function test_existing_inline_style_is_kept(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();
		Functions\when( 'wp_enqueue_script' )->justReturn();

		$html = str_replace( 'is-layout-flex">', 'is-layout-flex" style="--wp--style--unstable-gallery-gap: 8px">', self::GALLERY );
		$p = new \WP_HTML_Tag_Processor( $this->render( [ 'photopressLayout' => 'masonry' ], $html ) );
		$p->next_tag( 'figure' );

		$this->assertSame( '--wp--style--unstable-gallery-gap: 8px;--pp-column-width:300px;--pp-row-height:300px', $p->get_attribute( 'style' ) );
	}

	public function test_masonry_and_mosaic_load_the_layout_script_without_a_library(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();
		Functions\expect( 'wp_enqueue_script' )->twice()->with( 'photopress-gallery-layouts', \Mockery::any(), \Mockery::on( fn( $deps ) => ! in_array( 'masonry', $deps, true ) ), \Mockery::any(), true );

		$this->render( [ 'photopressLayout' => 'rows' ] );
		$this->render( [ 'photopressLayout' => 'mosaic' ] );
		$this->render( [ 'photopressLayout' => 'masonry' ] );
	}

	/**
	 * Laid out as soon as it is parsed, so the page is first painted with it
	 * in its columns: a script right after it calls the layout, whose code
	 * comes with the first masonry gallery on the page only.
	 */
	public function test_masonry_and_mosaic_are_followed_by_a_script_that_lays_them_out(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();
		Functions\when( 'wp_enqueue_script' )->justReturn();

		$call = 'window.photopressLayout&&photopressLayout(document.currentScript.previousElementSibling);';
		$outputs = [ $this->render( [ 'photopressLayout' => 'masonry' ] ), $this->render( [ 'photopressLayout' => 'mosaic' ] ), $this->render( [ 'photopressLayout' => 'masonry' ] ) ];

		foreach ( $outputs as $out ) {
			// Right after the gallery, so it is the script's previous element.
			$this->assertStringEndsWith( '</figure><script>' . $call . '</script>', $out );
		}

		// The code, and the class that hides galleries until they are laid
		// out, come before the first gallery only (when built).
		$all = implode( '', $outputs );
		$this->assertLessThanOrEqual( 1, substr_count( $all, 'photopressLayout=' ) );
		$this->assertSame( substr_count( $all, 'photopressLayout=' ), substr_count( $all, "classList.add('photopress-js')" ) );
		$this->assertStringNotContainsString( '<script', $this->render( [ 'photopressLayout' => 'rows' ] ) );
	}

	public function test_no_script_in_a_feed(): void {

		Functions\when( 'wp_enqueue_style' )->justReturn();
		Functions\when( 'wp_enqueue_script' )->justReturn();
		Functions\when( 'is_feed' )->justReturn( true );

		$this->assertStringNotContainsString( '<script', $this->render( [ 'photopressLayout' => 'masonry' ] ) );
	}

	public function test_core_gallery_gets_the_attributes_registered(): void {

		$module = ( new \ReflectionClass( gallery::class ) )->newInstanceWithoutConstructor();

		$args = $module->addGalleryAttributes( [ 'attributes' => [ 'columns' => [ 'type' => 'number' ] ] ], 'core/gallery' );
		$this->assertSame( [ 'columns', 'photopressLayout', 'photopressColumnWidth', 'photopressRowHeight', 'photopressSlideshow', 'photopressHideCaptions', 'photopressCaptionStyle', 'photopressSource', 'photopressTaxonomy', 'photopressTerm', 'photopressCount', 'photopressOrder', 'photopressShowHeading', 'photopressHeading', 'photopressDetails' ], array_keys( $args['attributes'] ) );

		$this->assertSame( [ 'x' => 1 ], $module->addGalleryAttributes( [ 'x' => 1 ], 'core/image' ) );
	}

	public function test_a_gallerys_images_are_loaded_together_when_photopress_reads_them(): void {

		$inner = [ [ 'blockName' => 'core/image', 'attrs' => [ 'id' => 10 ] ], [ 'blockName' => 'core/image', 'attrs' => [ 'id' => 11 ] ] ];
		$looked_up = [];
		Functions\when( 'wp_cache_get' )->alias( static function ( $id ) use ( &$looked_up ) {
			$looked_up[] = $id;
			return (object) [];
		} );

		// A plain gallery: WordPress loads its images as it needs them.
		gallery::primeGalleryImages( [ 'blockName' => 'core/gallery', 'attrs' => [], 'innerBlocks' => $inner ] );
		$this->assertSame( [], $looked_up );

		gallery::primeGalleryImages( [ 'blockName' => 'core/gallery', 'attrs' => [ 'photopressLayout' => 'mosaic' ], 'innerBlocks' => $inner ] );
		$this->assertSame( [ 10, 10, 11, 11 ], $looked_up, 'posts and metadata of both' );
	}

	public function test_a_video_in_a_layout_gets_the_shape_of_its_file_and_is_not_a_slideshow_item(): void {

		Functions\when( 'wp_get_attachment_metadata' )->alias( static fn( $id ) => 30 === $id ? [ 'width' => 1280, 'height' => 720 ] : false );

		$html  = str_replace( '<figure class="wp-block-image size-large"><img src="b.jpg"', '<figure class="wp-block-video"><video controls src="v.mp4"></video></figure><figure class="wp-block-image size-large"><img src="b.jpg"', self::GALLERY );
		$block = [
			'blockName'   => 'core/gallery',
			'attrs'       => [ 'photopressLayout' => 'rows' ],
			'innerBlocks' => [
				[ 'blockName' => 'core/image', 'attrs' => [ 'id' => 10 ] ],
				[ 'blockName' => 'core/video', 'attrs' => [ 'id' => 30 ] ],
				[ 'blockName' => 'core/image', 'attrs' => [ 'id' => 11 ] ],
			],
		];

		$module   = ( new \ReflectionClass( gallery::class ) )->newInstanceWithoutConstructor();
		$instance = (object) [ 'attributes' => [ 'photopressLayout' => 'rows', 'photopressColumnWidth' => 300, 'photopressRowHeight' => 300, 'photopressSlideshow' => true ] ];
		$p        = new \WP_HTML_Tag_Processor( $module->renderGalleryLayout( $html, $block, $instance ) );

		$p->next_tag( [ 'class_name' => 'wp-block-video' ] );
		$this->assertSame( '--pp-ar:1.7778', $p->get_attribute( 'style' ) );
		$this->assertFalse( (bool) $p->has_class( 'photopress-gallery-item' ) );

		// The images around it keep their places in the slideshow.
		$p->next_tag( [ 'class_name' => 'wp-block-image' ] );
		$this->assertSame( '1', $p->get_attribute( 'data-position' ) );
	}
}
