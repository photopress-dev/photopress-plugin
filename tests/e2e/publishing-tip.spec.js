/**
 * The tip in an image's details about the plugin that publishes from the
 * software the image was made in. The image's file is put back afterwards,
 * and so are the records of who turned the tip off and which plugins
 * publish to the site.
 */
const fs = require( 'fs' );
const path = require( 'path' );
const { test, expect } = require( './test' );
const { rest, file } = require( './rest' );
const { wp, lastLine } = require( './wp' );

const IMAGE = path.join( __dirname, '../fixtures/images/02-landscape-3x2.jpg' );
let saved;

/** The fixture image, as saved by this software. */
function madeIn( software ) {
	const jpeg = fs.readFileSync( IMAGE );
	const xmp = Buffer.from( `http://ns.adobe.com/xap/1.0/\0<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="${ software }"/></rdf:RDF></x:xmpmeta>` );
	const head = Buffer.from( [ 0xff, 0xe1, 0, 0 ] );
	head.writeUInt16BE( xmp.length + 2, 2 );
	return Buffer.concat( [ jpeg.subarray( 0, 2 ), head, xmp, jpeg.subarray( 2 ) ] );
}

const ADMIN = `get_users( [ 'role' => 'administrator', 'number' => 1, 'fields' => 'ID' ] )[0]`;

const clear = () => wp( 'eval', `delete_user_meta( ${ ADMIN }, 'photopress_publishing_tip_off' ); delete_option( 'photopress_publishing_plugins' );` );

test.beforeAll( () => {
	saved = lastLine( wp( 'eval', `echo base64_encode( wp_json_encode( [ get_user_meta( ${ ADMIN }, 'photopress_publishing_tip_off', true ), get_option( 'photopress_publishing_plugins', [] ) ] ) );` ) );
	clear();
} );

test.afterAll( () => {
	clear();
	wp( 'eval', `[ $off, $seen ] = json_decode( base64_decode( '${ saved }' ), true ); if ( $off ) { update_user_meta( ${ ADMIN }, 'photopress_publishing_tip_off', $off ); } if ( $seen ) { update_option( 'photopress_publishing_plugins', $seen ); }` );
} );

async function replaceWith( page, image, software ) {
	const replacement = software ? { ...file( '02-landscape-3x2.jpg', 'pp-fixture-replace-me.jpg' ), data: madeIn( software ).toString( 'base64' ) } : file( '02-landscape-3x2.jpg', 'pp-fixture-replace-me.jpg' );
	const done = await rest( page, { method: 'POST', route: `/photopress/v1/media/${ image }/file`, file: replacement } );
	expect( done.status, JSON.stringify( done.data ) ).toBe( 200 );
}

test( 'an image made in Lightroom Classic or Capture One has a tip, until it is turned off', async ( { page, made } ) => {
	const { image } = made.replace;
	const tip = page.locator( '.media-modal .photopress-publishing-tip' );

	// rest() sends its requests from a page of the site.
	await page.goto( '/wp-admin/upload.php' );

	try {
		await replaceWith( page, image, 'Adobe Photoshop Lightroom Classic 15.0 (Macintosh)' );
		await page.goto( `/wp-admin/upload.php?item=${ image }` );
		await expect( tip.getByText( 'Edited this image in Lightroom Classic?' ) ).toBeVisible( { timeout: 30000 } );
		await expect( tip.getByRole( 'link', { name: 'See how this works' } ) ).toHaveAttribute( 'href', 'https://photopress.io/lightroom/?utm_source=photopress-plugin&utm_medium=media&utm_campaign=publishing-plugins&utm_content=image-details' );
		await expect( tip ).not.toContainText( '$' );

		await replaceWith( page, image, 'Capture One 21 Macintosh' );
		await page.goto( `/wp-admin/post.php?post=${ image }&action=edit` );
		const onScreen = page.locator( '.photopress-publishing-tip' );
		await expect( onScreen.getByText( 'Edited this image in Capture One?' ) ).toBeVisible( { timeout: 30000 } );

		const saving = page.waitForResponse( ( response ) => /publishing-tip/.test( decodeURIComponent( response.url() ) ) && 'GET' !== response.request().method() );
		await onScreen.getByRole( 'button', { name: 'Don’t show this again' } ).click();
		await expect( onScreen ).toBeEmpty();
		expect( ( await saving ).status() ).toBe( 200 );

		await page.reload();
		await expect( page.getByRole( 'button', { name: 'Replace file' } ) ).toBeVisible();
		await expect( page.locator( '.photopress-publishing-tip' ) ).toHaveCount( 0 );
	} finally {
		await replaceWith( page, image );
	}
} );
