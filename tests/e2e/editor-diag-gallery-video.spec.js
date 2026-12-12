/**
 * Diagnostic, not for merging: how a gallery fares when a video is added the
 * ways an editor adds one, with and without Jetpack's Blocks module. Prints a
 * DIAG line per case and asserts nothing.
 */
const path = require( 'path' );
const { test } = require( './test' );
const { editorOnly, openEditor, canvas, insertBlock, imageBlocks, blocks, deletePosts } = require( './editor' );
const { wp, lastLine } = require( './wp' );

test.describe.configure( { mode: 'serial' } );
test.beforeEach( editorOnly );

const CLIP = path.join( __dirname, '../fixtures/videos/clip-16x9.webm' );
const uploads = [];
test.afterAll( () => deletePosts( uploads ) );

const ROUTES = [ 'library', 'upload', 'api' ];

for ( const jetpack of [ false, true ] ) {
	for ( const route of ROUTES ) {
		test( `diag: video by ${ route }, Jetpack Blocks ${ jetpack ? 'on' : 'off' }`, async ( { page, made: fixtures } ) => {
			const wasActive = '1' === lastLine( wp( 'eval', "echo (int) Jetpack::is_module_active( 'blocks' );" ) );
			wp( 'jetpack', 'module', jetpack ? 'activate' : 'deactivate', 'blocks' );
			const errors = [];
			page.on( 'console', ( msg ) => msg.type() === 'error' && /TypeError|ReferenceError/.test( msg.text() ) && errors.push( msg.text().split( '\n' )[ 0 ] ) );

			try {
				await openEditor( page );
				const id = await insertBlock( page, 'core/gallery', { linkTo: 'none' }, imageBlocks( fixtures.images.slice( 0, 2 ) ) );
				const gallery = canvas( page ).locator( `[data-block="${ id }"]` );
				let step = 'inserted';

				if ( route === 'api' ) {
					await page.evaluate( async ( [ g, videoId ] ) => {
						const media = await window.wp.data.resolveSelect( 'core' ).getMedia( videoId );
						window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( window.wp.blocks.createBlock( 'core/video', { id: videoId, src: media.source_url } ), 1, g );
					}, [ id, fixtures.video ] );
				} else {
					// What the + inserter puts in the gallery: an empty Video block.
					await page.evaluate( ( g ) => {
						window.wp.data.dispatch( 'core/block-editor' ).insertBlocks( window.wp.blocks.createBlock( 'core/video' ), 1, g );
					}, id );
					const placeholder = gallery.locator( '[data-type="core/video"]' );
					if ( route === 'library' ) {
						await placeholder.getByRole( 'button', { name: 'Media Library' } ).click();
						const modal = page.locator( '.media-modal' ).filter( { visible: true } );
						const tab = modal.getByRole( 'tab', { name: 'Media Library' } );
						if ( await tab.isVisible().catch( () => false ) ) {
							await tab.click();
						}
						await modal.locator( `li.attachment[data-id="${ fixtures.video }"]` ).click( { timeout: 30000 } );
						await modal.getByRole( 'button', { name: 'Select', exact: true } ).click();
						step = 'chosen';
					} else {
						await placeholder.locator( 'input[type="file"]' ).setInputFiles( CLIP );
						step = 'uploaded';
					}
				}

				// Time for the attachment to load and the gallery to react.
				await page.waitForTimeout( 8000 );
				const crashed = await canvas( page ).getByText( 'This block has encountered an error' ).count();
				const video = ( await blocks( page ) ).find( ( b ) => b.clientId === id )?.innerBlocks.find( ( b ) => b.name === 'core/video' );
				if ( route === 'upload' && video?.attributes?.id ) {
					uploads.push( video.attributes.id );
				}
				const attrs = video ? Object.keys( video.attributes ).filter( ( k ) => video.attributes[ k ] !== undefined ).sort() : null;
				console.log( 'DIAG ' + JSON.stringify( { wpVersion: process.env.PP_E2E_WP_VERSION, route, jetpack, step, crashed: crashed > 0, captionType: video ? typeof video.attributes.caption : null, attrs, errors } ) );
			} catch ( e ) {
				console.log( 'DIAG ' + JSON.stringify( { wpVersion: process.env.PP_E2E_WP_VERSION, route, jetpack, failed: String( e.message ).split( '\n' )[ 0 ], errors } ) );
			} finally {
				wp( 'jetpack', 'module', wasActive ? 'activate' : 'deactivate', 'blocks' );
			}
		} );
	}
}
