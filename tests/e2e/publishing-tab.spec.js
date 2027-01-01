/**
 * The Lightroom & Capture One settings tab, and the line about them on the
 * Metadata tab. Nothing is saved.
 */
const { test, expect } = require( './test' );

const PAGE = '/wp-admin/admin.php?page=photopress-core-base';
const PRODUCTS = {
	lightroom: { name: 'PhotoPress for Lightroom Classic', url: 'https://photopress.io/lightroom/' },
	'capture-one': { name: 'PhotoPress for Capture One', url: 'https://photopress.io/capture-one/' },
};

const utm = ( place ) => `?utm_source=photopress-plugin&utm_medium=settings&utm_campaign=publishing-plugins&utm_content=${ place }`;

test( 'the Lightroom & Capture One tab: both plugins, with images of its own', async ( { page } ) => {
	const elsewhere = [];
	page.on( 'request', ( request ) => {
		if ( /photopress\.io|github/.test( new URL( request.url() ).hostname ) ) {
			elsewhere.push( request.url() );
		}
	} );

	await page.goto( PAGE );
	await page.getByRole( 'tab', { name: 'Lightroom & Capture One' } ).click( { timeout: 30000 } );
	await expect( page ).toHaveURL( /#photopress_core_publishing$/ );

	for ( const [ id, { name, url } ] of Object.entries( PRODUCTS ) ) {
		const card = page.locator( `[data-product="${ id }"]` );
		await expect( card.getByRole( 'heading', { name } ) ).toBeVisible();
		await expect( card ).toContainText( '14-day free trial' );
		await expect( card ).not.toContainText( '$' );
		await expect( card.getByRole( 'link', { name: 'Learn more' } ) ).toHaveAttribute( 'href', url + utm( 'settings-tab' ) );
		for ( const img of await card.locator( 'img' ).all() ) {
			await expect.poll( () => img.evaluate( ( el ) => el.complete && el.naturalWidth ) ).toBeGreaterThan( 0 );
		}
	}

	await expect( page.getByRole( 'link', { name: 'Create an application password' } ) ).toHaveAttribute( 'href', 'profile.php#application-passwords-section' );
	expect( elsewhere ).toEqual( [] );
} );

test( 'the tab opens from its address, and the Metadata tab links to both plugins', async ( { page } ) => {
	await page.goto( PAGE + '#photopress_core_publishing' );
	await expect( page.getByRole( 'heading', { name: 'Publish from Lightroom or Capture One' } ) ).toBeVisible( { timeout: 30000 } );

	await page.getByRole( 'tab', { name: 'Metadata' } ).click();
	const line = page.locator( '.photopress-taxonomies__publishing' );
	await expect( line.getByRole( 'link', { name: 'Lightroom Classic' } ) ).toHaveAttribute( 'href', PRODUCTS.lightroom.url + utm( 'metadata-tab' ) );
	await expect( line.getByRole( 'link', { name: 'Capture One' } ) ).toHaveAttribute( 'href', PRODUCTS[ 'capture-one' ].url + utm( 'metadata-tab' ) );
} );

test( 'on a phone the page is no wider than the screen', async ( { page } ) => {
	await page.setViewportSize( { width: 390, height: 800 } );
	await page.goto( PAGE + '#photopress_core_publishing' );
	await expect( page.locator( '.photopress-products__setup' ) ).toBeVisible( { timeout: 30000 } );
	expect( await page.evaluate( () => document.documentElement.scrollWidth ) ).toBeLessThanOrEqual( 390 );
} );
