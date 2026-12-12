/**
 * Videos in core/gallery: a Gallery Slideshow shows one as a slide of its
 * poster that plays on a press; the gallery, in WordPress's columns or a
 * PhotoPress layout, sizes it as it sizes its images.
 */
const { test, expect } = require( './test' );

const ROOT = '.wp-block-photopress-gallery-slideshow';
const CURRENT = `${ ROOT } .photopress-gallery-slideshow__slide.is-current`;

const current = ( page ) => page.locator( ROOT ).evaluate( ( root ) => root.photopressSlideshow.current() );

test.describe( 'a slideshow of a gallery with a video', () => {
	test.beforeEach( async ( { page, made } ) => {
		await page.goto( `/?page_id=${ made.pages.video }&preview=true` );
		await page.locator( ROOT ).scrollIntoViewIfNeeded();
	} );

	test( 'the video is a slide of its poster, with a play button and a marked thumbnail', async ( { page, made } ) => {
		const slides = page.locator( `${ ROOT } .photopress-gallery-slideshow__slide` );
		await expect( slides ).toHaveCount( made.images.length + 1 );
		await expect( slides.nth( 1 ) ).toHaveClass( /is-video/ );
		await expect( slides.nth( 1 ) ).toHaveAttribute( 'data-id', String( made.video ) );
		await expect( slides.nth( 1 ).locator( 'video' ) ).toHaveCount( 0 );
		await expect( slides.nth( 1 ).locator( '.photopress-gallery-slideshow__play' ) ).toHaveAttribute( 'aria-label', 'Play video: Fixture clip' );

		const thumbnails = page.locator( `${ ROOT } .photopress-gallery-slideshow__thumbnail` );
		await expect( thumbnails.nth( 1 ) ).toHaveClass( /is-video/ );
		await expect( thumbnails.nth( 0 ) ).not.toHaveClass( /is-video/ );
	} );

	test( 'play puts the video in the poster\'s place and plays it; leaving the slide pauses it', async ( { page } ) => {
		await page.locator( `${ ROOT } .photopress-gallery-slideshow__thumbnail` ).nth( 1 ).click();
		const poster = await page.locator( `${ CURRENT } img` ).boundingBox();
		const play = await page.locator( `${ CURRENT } .photopress-gallery-slideshow__play` ).boundingBox();

		// The button in the middle of the poster.
		expect( Math.abs( play.x + play.width / 2 - ( poster.x + poster.width / 2 ) ) ).toBeLessThan( 2 );
		expect( Math.abs( play.y + play.height / 2 - ( poster.y + poster.height / 2 ) ) ).toBeLessThan( 2 );

		await page.locator( `${ CURRENT } .photopress-gallery-slideshow__play` ).click();
		const video = page.locator( `${ CURRENT } video` );
		await expect( video ).toBeVisible();
		await expect( page.locator( `${ CURRENT } img` ) ).toBeHidden();
		await expect.poll( () => video.evaluate( ( v ) => ! v.paused || v.ended ) ).toBe( true );
		expect( await current( page ) ).toBe( 1 );

		const box = await video.boundingBox();
		expect( Math.abs( box.width - poster.width ) ).toBeLessThan( 2 );
		expect( Math.abs( box.height - poster.height ) ).toBeLessThan( 2 );

		// A mouse press on the video is the video's.
		await page.mouse.click( box.x + box.width * 0.8, box.y + box.height / 2 );
		expect( await current( page ) ).toBe( 1 );

		const handle = await video.elementHandle();
		await page.locator( ROOT ).evaluate( ( root ) => root.photopressSlideshow.next() );
		expect( await handle.evaluate( ( v ) => v.paused ) ).toBe( true );
	} );
} );

test( 'in WordPress\'s columns, a video is as wide as the images', async ( { page, made } ) => {
	await page.goto( `/?page_id=${ made.pages.video }&preview=true` );
	const gallery = page.locator( '#video-gallery' );
	const image = await gallery.locator( '.wp-block-image' ).first().boundingBox();
	const video = await gallery.locator( '.wp-block-video' ).boundingBox();

	expect( Math.abs( video.width - image.width ) ).toBeLessThan( 1 );
	expect( Math.abs( video.y - image.y ) ).toBeLessThan( 1 );
} );

test( 'in a mosaic, a video takes a place of its shape in its row', async ( { page, made } ) => {
	await page.goto( `/?page_id=${ made.pages.videoMosaic }&preview=true` );
	const gallery = page.locator( '.wp-block-gallery.photopress-layout-mosaic' );
	await expect( gallery ).toHaveClass( /photopress-laid-out/ );

	const item = gallery.locator( '.wp-block-video' );
	await expect( item ).toHaveAttribute( 'style', /--pp-ar:\s*1\.7778/ );

	const box = await item.boundingBox();
	const neighbour = await gallery.locator( '.wp-block-image' ).first().boundingBox();
	expect( Math.abs( box.height - neighbour.height ) ).toBeLessThan( 1 );
	expect( Math.abs( box.width / box.height - 16 / 9 ) ).toBeLessThan( 0.05 );
} );
