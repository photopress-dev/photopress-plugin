<?php

namespace PhotoPress\Tests;

use Brain\Monkey\Functions;
use PHPUnit\Framework\Attributes\DataProvider;
use PhotoPress\modules\media\PublishingTip;

/**
 * The tip in an image's details about the plugin that publishes from the
 * software the image was made in.
 */
final class PublishingTipTest extends TestCase {

	private array $seen = [];
	private $off = '';
	private bool $can_upload = true;
	private string $original = '';
	private string $attached = '';

	protected function setUp(): void {

		parent::setUp();

		Functions\stubs( [
			'get_current_user_id'         => 1,
			'get_user_meta'               => fn() => $this->off,
			'get_option'                  => fn() => $this->seen,
			'update_option'               => function ( $name, $value ) { $this->seen = $value; },
			'current_user_can'            => fn() => $this->can_upload,
			'wp_attachment_is_image'      => true,
			'wp_get_original_image_path'  => fn() => $this->original,
			'get_attached_file'           => fn() => $this->attached,
		] );
	}

	public static function software(): array {

		return [
			[ 'Adobe Photoshop Lightroom Classic 15.0 (Macintosh)', 'lightroom' ],
			[ 'Adobe Lightroom Classic 14.2 (Windows)', 'lightroom' ],
			[ 'Adobe Photoshop Lightroom 6.0 (Macintosh)', 'lightroom' ],
			[ 'Capture One 21 Macintosh', 'capture-one' ],
			[ 'Capture One Macintosh', 'capture-one' ],
			[ 'Adobe Lightroom 8.0 (Macintosh)', '' ],
			[ 'Adobe Photoshop 27.11 (Macintosh)', '' ],
			[ '', '' ],
			[ null, '' ],
			[ [ 'Capture One' ], '' ],
		];
	}

	#[DataProvider( 'software' )]
	public function test_the_plugin_for_the_software( $software, string $plugin ): void {

		$this->assertSame( $plugin, PublishingTip::pluginForSoftware( $software ) );
	}

	private function image( string $software ): string {

		$xmp = '<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="' . $software . '"/></rdf:RDF></x:xmpmeta>';
		$app1 = "http://ns.adobe.com/xap/1.0/\0" . $xmp;

		return $this->tempFile( "\xFF\xD8\xFF\xE1" . pack( 'n', strlen( $app1 ) + 2 ) . $app1 . "\xFF\xDA\x00\x02\xFF\xD9" );
	}

	public function test_an_image_is_read_from_its_original_first(): void {

		$this->original = $this->image( 'Capture One 21 Macintosh' );
		$this->attached = $this->image( 'Adobe Photoshop Lightroom Classic 15.0 (Macintosh)' );
		$this->assertSame( 'capture-one', PublishingTip::pluginFor( 12 ) );

		$this->original = '/no/such/file.jpg';
		$this->assertSame( 'lightroom', PublishingTip::pluginFor( 12 ) );
	}

	public function test_no_tip_when_turned_off_or_for_a_plugin_in_use(): void {

		$this->attached = $this->image( 'Capture One 21 Macintosh' );

		$this->seen = [ 'lightroom' ];
		$this->assertSame( 'capture-one', PublishingTip::pluginFor( 12 ) );

		$this->seen = [ 'capture-one' ];
		$this->assertSame( '', PublishingTip::pluginFor( 12 ) );

		$this->seen = [];
		$this->off  = '1';
		$this->assertSame( '', PublishingTip::pluginFor( 12 ) );
	}

	private function request( string $agent ) {

		$request = new class( $agent ) {
			public function __construct( private string $agent ) {}
			public function get_header() { return $this->agent; }
		};

		return PublishingTip::noticePlugin( 'as it was', null, $request );
	}

	public function test_a_plugin_is_noticed_by_its_requests(): void {

		$this->can_upload = false;
		$this->request( 'PhotoPress-Lightroom/1.0.2' );
		$this->assertSame( [], $this->seen, 'not someone who can upload' );

		$this->can_upload = true;
		$this->assertSame( 'as it was', $this->request( 'Mozilla/5.0' ) );
		$this->assertSame( [], $this->seen );

		$this->assertSame( 'as it was', $this->request( 'PhotoPress-Lightroom/1.0.2' ) );
		$this->request( 'PhotoPress-Lightroom/1.0.3' );
		$this->request( 'PhotoPress-CaptureOne' );
		$this->assertSame( [ 'lightroom', 'capture-one' ], $this->seen );
		$this->assertFalse( (bool) PublishingTip::isOn() );
	}
}
