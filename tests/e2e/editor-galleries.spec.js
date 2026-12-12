/**
 * The PhotoPress galleries in the block editor: offered in the inserter,
 * their PhotoPress settings in the sidebar, the layout switched by those
 * settings and by the block's variations, and what is saved and shown on
 * the site. Runs only with PP_E2E_EDITOR=1 (editor.js).
 */
const { test, expect } = require( './test' );
const { editorOnly, openEditor, canvas, insertBlock, imageBlocks, selectBlock, attributesOf, save, savedContent, deletePosts, openPanel, invalidBlocks, blocks } = require( './editor' );
const { wp, lastLine } = require( './wp' );

test.describe.configure( { mode: 'serial' } );
test.beforeEach( editorOnly );

const made = [];
test.afterAll( () => deletePosts( made ) );

test( 'the inserter offers Masonry, Rows, Mosaic, Taxonomy and Child Pages Galleries', async ( { page } ) => {
	await openEditor( page );

	const titles = await page.evaluate( () => window.wp.blocks.getBlockVariations( 'core/gallery', 'inserter' ).map( ( v ) => v.title ) );
	expect( titles ).toEqual( expect.arrayContaining( [ 'Masonry Gallery', 'Rows Gallery', 'Mosaic Gallery', 'Taxonomy Gallery', 'Child Pages Gallery' ] ) );

	// As a person finds them.
	await page.getByRole( 'button', { name: /block inserter/i } ).first().click();
	await page.getByRole( 'searchbox' ).first().fill( 'photopress' );
	for ( const title of [ 'Masonry Gallery', 'Rows Gallery', 'Mosaic Gallery', 'Taxonomy Gallery', 'Child Pages Gallery' ] ) {
		await expect( page.getByRole( 'option', { name: title, exact: true } ) ).toBeVisible();
	}

	// The legacy blocks are not offered.
	for ( const title of [ 'PhotoPress Gallery', 'Child Pages' ] ) {
		await expect( page.getByRole( 'option', { name: title, exact: true } ) ).toHaveCount( 0 );
	}
} );

test( 'a Masonry Gallery: its column width and caption style set in the PhotoPress panel, saved and laid out on the site', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const id = await insertBlock( page, 'core/gallery', { photopressLayout: 'masonry', linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 4 ) ) );
	const sidebar = await selectBlock( page, id );
	await openPanel( sidebar, 'PhotoPress' );

	await expect( sidebar.getByLabel( 'Layout', { exact: true } ) ).toHaveValue( 'masonry' );
	await expect( sidebar.getByLabel( 'Row height', { exact: true } ) ).toHaveCount( 0 );
	await sidebar.getByRole( 'spinbutton', { name: 'Column width' } ).fill( '250' );
	await sidebar.getByLabel( 'Captions', { exact: true } ).selectOption( 'below' );

	// WordPress's own Columns setting does nothing in a PhotoPress layout.
	await expect( sidebar.locator( '[data-pp-hidden="1"]' ) ).toHaveCount( 1 );

	// The canvas lays it out as the site will.
	const block = canvas( page ).locator( `[data-block="${ id }"]` );
	await expect( block ).toHaveClass( /photopress-layout-masonry/ );
	await expect( block ).toHaveClass( /photopress-captions-below/ );
	expect( await block.getAttribute( 'style' ) ).toMatch( /--pp-column-width:\s*250px/ );

	expect( await attributesOf( page, id ) ).toMatchObject( { photopressLayout: 'masonry', photopressColumnWidth: 250, photopressCaptionStyle: 'below' } );

	const post = await save( page );
	made.push( post.id );
	const content = savedContent( post.id );
	expect( content ).toMatch( /<!-- wp:gallery \{[^}]*"photopressLayout":"masonry","photopressColumnWidth":250/ );
	expect( content ).toMatch( /<!-- wp:gallery \{[^}]*"photopressCaptionStyle":"below"/ );

	await page.goto( post.link );
	const gallery = page.locator( '.wp-block-gallery.photopress-layout' );
	await expect( gallery ).toHaveClass( /photopress-layout-masonry/ );
	await expect( gallery ).toHaveClass( /photopress-captions-below/ );
	await expect( gallery.locator( '.wp-block-image' ) ).toHaveCount( 4 );
} );

test( 'the layout switched in the PhotoPress panel and by the block’s variations; back to columns gives WordPress’s Columns back', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const id = await insertBlock( page, 'core/gallery', { photopressLayout: 'masonry', linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 3 ) ) );
	const sidebar = await selectBlock( page, id );
	await openPanel( sidebar, 'PhotoPress' );

	await sidebar.getByLabel( 'Layout', { exact: true } ).selectOption( 'rows' );
	await expect( sidebar.getByRole( 'spinbutton', { name: 'Row height' } ) ).toBeVisible();
	await expect( sidebar.getByRole( 'spinbutton', { name: 'Column width' } ) ).toHaveCount( 0 );
	await expect( canvas( page ).getByRole( 'document', { name: 'Block: Rows Gallery' } ) ).toHaveCount( 1 );

	// From the block card's variations.
	await sidebar.getByRole( 'button', { name: 'Transform to variation' } ).click();
	await page.getByRole( 'menuitemradio', { name: /Mosaic Gallery/ } ).click();
	expect( ( await attributesOf( page, id ) ).photopressLayout ).toBe( 'mosaic' );
	await openPanel( sidebar, 'PhotoPress' );
	await expect( sidebar.getByLabel( 'Layout', { exact: true } ) ).toHaveValue( 'mosaic' );

	await sidebar.getByLabel( 'Layout', { exact: true } ).selectOption( '' );
	expect( ( await attributesOf( page, id ) ).photopressLayout ).toBeUndefined();
	await expect( sidebar.locator( '[data-pp-hidden="1"]:visible' ) ).toHaveCount( 0 );
	await expect( canvas( page ).locator( `[data-block="${ id }"]` ) ).not.toHaveClass( /photopress-layout/ );
} );

test( 'switching from any variation to any other, as the switcher does, names the block by the one chosen', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const id = await insertBlock( page, 'core/gallery', { linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 2 ) ) );

	// Every variation in the switcher, as this WordPress has them: core's own
	// and PhotoPress's, so one added by either is covered.
	const results = await page.evaluate( ( clientId ) => {
		const { select, dispatch } = window.wp.data;
		const switchable = select( 'core/blocks' ).getBlockVariations( 'core/gallery', 'transform' );
		const out = [];

		for ( const from of switchable ) {
			for ( const to of switchable ) {
				// As the switcher applies a variation: its attributes over the block's.
				dispatch( 'core/block-editor' ).updateBlockAttributes( clientId, { ...from.attributes } );
				dispatch( 'core/block-editor' ).updateBlockAttributes( clientId, { ...to.attributes } );
				const attributes = select( 'core/block-editor' ).getBlockAttributes( clientId );
				out.push( { from: from.name, to: to.name, active: select( 'core/blocks' ).getActiveBlockVariation( 'core/gallery', attributes )?.name } );
			}
		}

		return out;
	}, id );

	expect( results.length ).toBeGreaterThan( 1 );
	expect( results.filter( ( r ) => r.active !== r.to ) ).toEqual( [] );
} );

test( 'a Masonry Gallery switched to WordPress\'s Gallery Grid is a grid, in the editor and on the site', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const hasGrid = await page.evaluate( () => window.wp.blocks.getBlockVariations( 'core/gallery', 'transform' ).some( ( v ) => v.name === 'gallery-grid' ) );
	test.skip( ! hasGrid, 'Gallery Grid is WordPress 7.2\'s' );

	const id = await insertBlock( page, 'core/gallery', { photopressLayout: 'masonry', linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 3 ) ) );
	const sidebar = await selectBlock( page, id );
	await sidebar.getByRole( 'button', { name: 'Transform to variation' } ).click();
	await page.getByRole( 'menuitemradio', { name: /Gallery Grid/ } ).click();

	expect( await attributesOf( page, id ) ).toMatchObject( { layout: { type: 'grid' } } );
	expect( ( await attributesOf( page, id ) ).photopressLayout ).toBeUndefined();
	await expect( canvas( page ).getByRole( 'document', { name: 'Block: Gallery Grid' } ) ).toHaveCount( 1 );
	await expect( canvas( page ).locator( `[data-block="${ id }"]` ) ).not.toHaveClass( /photopress-layout/ );

	const post = await save( page );
	made.push( post.id );
	await page.goto( post.link );
	const gallery = page.locator( '.wp-block-gallery' );
	await expect( gallery ).toHaveClass( /is-layout-grid/ );
	await expect( gallery ).not.toHaveClass( /photopress-layout/ );
} );

test( 'Slideshow turned on in the PhotoPress panel is saved', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const id = await insertBlock( page, 'core/gallery', { photopressLayout: 'rows', linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 3 ) ) );
	const sidebar = await selectBlock( page, id );
	await openPanel( sidebar, 'PhotoPress' );
	await sidebar.getByLabel( 'Slideshow', { exact: true } ).check();

	const post = await save( page );
	made.push( post.id );
	expect( savedContent( post.id ) ).toContain( '"photopressSlideshow":true' );
} );

test( 'a Video block may go in a gallery, beside its images, and its slideshow shows it as a slide', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const id = await insertBlock( page, 'core/gallery', { linkTo: 'none', anchor: 'editor-video-gallery' }, imageBlocks( fixtures.images.slice( 0, 2 ) ) );

	expect( await page.evaluate( ( gallery ) => window.wp.data.select( 'core/block-editor' ).canInsertBlockType( 'core/video', gallery ), id ) ).toBe( true );

	await page.evaluate( async ( [ gallery, videoId ] ) => {
		const media = await window.wp.data.resolveSelect( 'core' ).getMedia( videoId );
		const { createBlock } = window.wp.blocks;
		window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( createBlock( 'core/video', { id: videoId, src: media.source_url } ), 1, gallery );
	}, [ id, fixtures.video ] );
	await insertBlock( page, 'photopress/gallery-slideshow', { galleryAnchor: 'editor-video-gallery' } );

	// The video sits in the gallery as wide as the images.
	const block = canvas( page ).locator( `[data-block="${ id }"]` );
	const video = await block.locator( '.wp-block-video' ).boundingBox();
	const image = await block.locator( '.wp-block-image' ).first().boundingBox();
	expect( Math.abs( video.width - image.width ) ).toBeLessThan( 2 );

	const post = await save( page );
	made.push( post.id );
	expect( await invalidBlocks( page ) ).toEqual( [] );
	expect( savedContent( post.id ) ).toMatch( /<!-- wp:gallery[^>]*-->.*<!-- wp:video \{"id":\d+\}/s );

	await page.goto( post.link );
	const slides = page.locator( '.wp-block-photopress-gallery-slideshow .photopress-gallery-slideshow__slide' );
	await expect( slides ).toHaveCount( 3 );
	await expect( slides.nth( 1 ) ).toHaveClass( /is-video/ );
} );

test( 'with Jetpack, which wraps every Video block in the editor, a gallery video is as wide as the images and on their row', async ( { page, made: fixtures } ) => {
	// Jetpack's editor code loads when its Blocks module is on, as it is on a
	// connected site; its VideoPress part wraps every Video block in a div.
	const wasActive = '1' === lastLine( wp( 'eval', "echo (int) Jetpack::is_module_active( 'blocks' );" ) );
	wp( 'jetpack', 'module', 'activate', 'blocks' );

	try {
		await openEditor( page );
		const id = await insertBlock( page, 'core/gallery', { linkTo: 'none', columns: 4 }, imageBlocks( fixtures.images.slice( 0, 3 ) ) );

		await page.evaluate( async ( [ gallery, videoId ] ) => {
			const media = await window.wp.data.resolveSelect( 'core' ).getMedia( videoId );
			const { createBlock } = window.wp.blocks;
			// A caption, as a Video block chosen or uploaded in the editor has one.
			// Made in code without one, with Jetpack's Blocks module on, the
			// video crashes the gallery: WordPress applies the gallery's image
			// settings to it and reads its caption's length.
			window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( createBlock( 'core/video', { id: videoId, src: media.source_url, caption: '' } ), 1, gallery );
		}, [ id, fixtures.video ] );

		const block = canvas( page ).locator( `[data-block="${ id }"]` );

		// Jetpack's wrapper is there: the video is not one of the gallery's own children.
		await expect( block.locator( ':scope > div > figure.wp-block-video' ) ).toHaveCount( 1 );

		// Four columns, four items: one row, the video as wide as the images.
		await expect.poll( async () => {
			const video = await block.locator( 'figure.wp-block-video' ).boundingBox();
			const image = await block.locator( 'figure.wp-block-image' ).last().boundingBox();
			return Math.abs( video.width - image.width ) < 2 && Math.abs( video.y - image.y ) < 2;
			// Jetpack hides the video while it shows its "Generating preview" first.
		}, { timeout: 20000 } ).toBe( true );
	} finally {
		if ( ! wasActive ) {
			wp( 'jetpack', 'module', 'deactivate', 'blocks' );
		}
	}
} );

test( 'the gallery\'s Add button keeps a video already in the gallery', async ( { page, made: fixtures } ) => {
	await openEditor( page );
	const [ first, second ] = fixtures.images;
	const id = await insertBlock( page, 'core/gallery', { linkTo: 'none' }, imageBlocks( [ first, second ] ) );

	await page.evaluate( async ( [ gallery, videoId ] ) => {
		const media = await window.wp.data.resolveSelect( 'core' ).getMedia( videoId );
		const { createBlock } = window.wp.blocks;
		window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( createBlock( 'core/video', { id: videoId, src: media.source_url } ), 1, gallery );
	}, [ id, fixtures.video ] );
	await selectBlock( page, id );

	// Add, then the Media Library: the window opens on the library, with the
	// gallery's items chosen. An image is added to them, and the gallery updated.
	// The library lists the newest images first, a page at a time, without the
	// gallery's own: the first one shown is added.
	await page.getByRole( 'button', { name: 'Add', exact: true } ).click();
	await page.getByRole( 'menuitem', { name: 'Open Media Library' } ).click();
	const modal = page.locator( '.media-modal' ).filter( { visible: true } );
	// It opens on Upload files.
	await modal.getByRole( 'tab', { name: 'Media Library' } ).click();
	const choice = modal.locator( 'li.attachment' ).first();
	const added = Number( await choice.getAttribute( 'data-id' ) );
	await choice.click();
	await modal.getByRole( 'button', { name: 'Add to gallery' } ).click();
	await modal.getByRole( 'button', { name: 'Update gallery' } ).click();

	const items = async () => ( await blocks( page ) ).find( ( b ) => b.clientId === id ).innerBlocks.map( ( b ) => [ b.name, b.attributes.id ] );
	await expect.poll( items ).toEqual( [
		[ 'core/image', first ],
		[ 'core/video', fixtures.video ],
		[ 'core/image', second ],
		[ 'core/image', added ],
	] );
} );
