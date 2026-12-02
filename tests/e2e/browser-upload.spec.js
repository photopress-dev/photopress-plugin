/**
 * An image uploaded in the Media Library whose sizes the browser makes
 * (WordPress 7.2, in Chromium 137 or later), compared with the same file
 * uploaded through the REST API, whose sizes the server makes, as the
 * Lightroom publisher's are: the same title, caption, description and terms,
 * the license in every file, only the sizes turned on, and the quality
 * recorded. Skips where the Media Library makes no sizes in the browser.
 */
const fs = require( 'fs' );
const os = require( 'os' );
const path = require( 'path' );
const { test, expect } = require( './test' );
const { rest } = require( './rest' );
const { wp, lastLine } = require( './wp' );

const METADATA = 'photopress_core_metadata';
const IMAGES = 'photopress_core_images';
const FIXTURE = path.join( __dirname, '..', 'fixtures', 'images', '02-landscape-3x2.jpg' );

test.describe.configure( { mode: 'serial' } );

const saved = {};
const made = [];
// Over the 2560 pixels at which WordPress keeps the upload as the original
// and makes a "-scaled" copy to show.
const name = `pp-browser-upload-${ Date.now() }.jpg`;
const big = path.join( os.tmpdir(), name );

test.beforeAll( () => {
	// Neither is there until its settings are first saved.
	for ( const key of [ METADATA, IMAGES ] ) {
		try {
			saved[ key ] = lastLine( wp( 'option', 'get', key, '--format=json' ) );
		} catch ( e ) {
			saved[ key ] = null;
		}
	}

	wp( 'option', 'update', METADATA, JSON.stringify( {
		...JSON.parse( saved[ METADATA ] || '{}' ),
		embed_licensor_enable: true,
		web_statement_of_rights: 'https://example.test/license',
		licensor_name: 'Test Licensor',
		licensor_url: 'https://licensor.example',
	} ), '--format=json' );
	wp( 'option', 'update', IMAGES, JSON.stringify( { quality: 77, disabled_sizes: 'medium_large' } ), '--format=json' );

	// The fixture made bigger, with its XMP: title, keywords, people and so
	// on. Imagick does not read the fixture's packet, so it is set again.
	wp( 'eval', `
		$im = new Imagick( ${ JSON.stringify( FIXTURE ) } );
		$im->resizeImage( 3000, 2000, Imagick::FILTER_LANCZOS, 1 );
		preg_match( '/<\\?xpacket begin.*?<\\?xpacket end="w"\\?>/s', file_get_contents( ${ JSON.stringify( FIXTURE ) } ), $xmp );
		$im->setImageProfile( 'xmp', $xmp[0] );
		$im->writeImage( ${ JSON.stringify( big ) } );
	` );
} );

test.afterAll( () => {
	if ( made.length ) {
		wp( 'post', 'delete', ...made.map( String ), '--force' );
	}

	for ( const key of [ METADATA, IMAGES ] ) {
		if ( saved[ key ] ) {
			wp( 'option', 'update', key, saved[ key ], '--format=json' );
		} else {
			wp( 'eval', `delete_option( '${ key }' );` );
		}
	}
	fs.rmSync( big, { force: true } );
} );

/** An uploaded image as PhotoPress leaves it: its text, terms, sizes, quality and the license in each file. */
function summary( id ) {
	return JSON.parse( lastLine( wp( 'eval', `
		$id   = ${ Number( id ) };
		$post = get_post( $id );
		$meta = wp_get_attachment_metadata( $id );
		$dir  = dirname( get_attached_file( $id ) );

		$files = [ 'original' => wp_get_original_image_path( $id ), 'main' => get_attached_file( $id ) ];
		foreach ( $meta['sizes'] ?? [] as $size => $data ) {
			$files[ $size ] = "$dir/{$data['file']}";
		}

		$licensed = [];
		foreach ( $files as $key => $file ) {
			if ( ! is_readable( $file ) ) {
				$licensed[ $key ] = 'missing';
				continue;
			}
			$md = new PhotoPress\\modules\\metadata\\XmpReader();
			$md->loadFromFile( $file );
			$licensed[ $key ] = $md->getXmp( 'xmpRights:WebStatement' );
		}
		ksort( $licensed );

		$terms = [];
		foreach ( get_object_taxonomies( 'attachment' ) as $taxonomy ) {
			$names = wp_get_object_terms( $id, $taxonomy, [ 'fields' => 'names' ] );
			if ( $names && ! is_wp_error( $names ) ) {
				sort( $names );
				$terms[ $taxonomy ] = $names;
			}
		}

		$sizes = array_keys( $meta['sizes'] ?? [] );
		sort( $sizes );

		echo wp_json_encode( [
			'title'       => $post->post_title,
			'caption'     => $post->post_excerpt,
			'description' => $post->post_content,
			'terms'       => $terms,
			'sizes'       => $sizes,
			'scaled'      => ! empty( $meta['original_image'] ),
			'quality'     => (int) get_post_meta( $id, PhotoPress\\modules\\images\\images::QUALITY_META, true ),
			'licensed'    => $licensed,
		] );
	` ) ) );
}

test( 'an image whose sizes the browser makes is as one whose sizes the server makes', async ( { page } ) => {
	test.setTimeout( 120000 );

	await page.goto( '/wp-admin/upload.php?mode=grid' );
	const isolated = await page.evaluate( () => window.crossOriginIsolated );
	test.skip( ! isolated, 'The Media Library makes sizes in the browser from WordPress 7.2, in Chromium 137 or later.' );

	// In the browser: the sizes are sent one by one, then finalize.
	const finalized = page.waitForResponse( ( response ) => /\/wp\/v2\/media\/\d+\/finalize/.test( decodeURIComponent( response.url() ) ) && 'POST' === response.request().method(), { timeout: 90000 } );
	await page.locator( 'input[type="file"]' ).first().setInputFiles( big );
	const response = await finalized;
	expect( response.status() ).toBeLessThan( 300 );
	const browserId = Number( decodeURIComponent( response.url() ).match( /\/wp\/v2\/media\/(\d+)\/finalize/ )[ 1 ] );
	made.push( browserId );

	// On the server, as the Lightroom publisher uploads.
	const uploaded = await rest( page, { method: 'POST', route: '/wp/v2/media', file: { name, type: 'image/jpeg', data: fs.readFileSync( big ).toString( 'base64' ) }, multipart: true } );
	expect( uploaded.status, JSON.stringify( uploaded.data ) ).toBe( 201 );
	made.push( uploaded.data.id );

	const inBrowser = summary( browserId );
	const onServer = summary( uploaded.data.id );

	// What either path gives.
	expect( onServer.title ).toBe( 'Bob' );
	expect( onServer.scaled ).toBe( true );
	expect( onServer.sizes ).not.toContain( 'medium_large' );
	expect( onServer.quality ).toBe( 77 );
	expect( Object.values( onServer.licensed ) ).toEqual( Object.values( onServer.licensed ).map( () => 'https://example.test/license' ) );

	expect( inBrowser ).toEqual( onServer );
} );
