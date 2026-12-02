import { test, expect, vi } from 'vitest';

const registered = [];

vi.mock( '@wordpress/blocks', () => ( {
	registerBlockVariation: ( block, variation ) => registered.push( { block, ...variation } ),
} ) );

const { applyFilters } = await import( '@wordpress/hooks' );
const { captionClassOf, captionStyleOf, childPagesSummaryOf, isImageArchiveTemplate, layoutOf, sourceFor, summaryOf, templateSlugOf } = await import( '../../src/variations/gallery-layouts' );

const variation = ( name ) => registered.find( ( v ) => v.name === name );

/*
 * WordPress 7.2's own gallery variations, as RC4 defines them
 * (packages/block-library/src/gallery/variations.js).
 */
const isGalleryFlexLayout = ( layout ) => {
	const type = layout && 'object' === typeof layout ? layout.type : undefined;
	return 'string' !== typeof type || '' === type || 'flex' === type;
};
const CORE_72 = [
	{ name: 'dynamic-gallery', title: 'Dynamic Gallery', attributes: { dynamicContent: { source: 'core/attached-media' } }, isActive: ( a ) => !! a.dynamicContent, scope: [] },
	{ name: 'gallery-flex', title: 'Gallery', attributes: { layout: { type: 'flex' } }, isActive: ( a ) => isGalleryFlexLayout( a.layout ), scope: [ 'transform' ] },
	{ name: 'gallery-grid', title: 'Gallery Grid', attributes: { layout: { type: 'grid' } }, isActive: ( a ) => a.layout?.type === 'grid', scope: [ 'transform' ] },
];

/**
 * The gallery's variations in the editor's order: the block's own (as the
 * registerBlockType filter leaves them), then those registered after.
 *
 * @param {Object[]} own The block's own, before the filter.
 */
const variationsWith = ( own ) => [
	...applyFilters( 'blocks.registerBlockType', { attributes: {}, variations: own }, 'core/gallery' ).variations,
	...registered.filter( ( v ) => v.block === 'core/gallery' ),
];

/** The variation the editor names a block by: the first active, as getActiveBlockVariation(). */
const activeOf = ( variations, attributes ) => variations.find( ( v ) => 'function' === typeof v.isActive && v.isActive( attributes, v.attributes ) )?.name;

/** As the switcher applies a variation: its attributes merged over the block's. */
const switchTo = ( attributes, v ) => ( { ...attributes, ...v.attributes } );

test( 'before WordPress 7.2, each layout can be switched to, and back to the plain gallery', () => {
	const variations = variationsWith( [] );
	const switchable = variations.filter( ( v ) => v.scope.includes( 'transform' ) ).map( ( v ) => v.name );

	expect( switchable ).toEqual( [ 'photopress-columns', 'photopress-masonry', 'photopress-rows', 'photopress-mosaic' ] );

	const plain = variations[ 0 ];
	expect( plain.scope ).toEqual( [ 'transform' ] );
	expect( switchTo( { photopressLayout: 'masonry', layout: { type: 'flex' }, photopressSlideshow: true, columns: 3 }, plain ) )
		.toEqual( { photopressLayout: undefined, layout: { type: 'flex' }, photopressSlideshow: true, columns: 3 } );
	expect( plain.isActive( {} ) ).toBe( true );
	expect( plain.isActive( { photopressLayout: 'rows' } ) ).toBe( false );
} );

test( 'on WordPress 7.2, core\'s Gallery is the way back, with no second one, and core\'s variations clear the PhotoPress layout', () => {
	const variations = variationsWith( CORE_72 );
	const switchable = variations.filter( ( v ) => v.scope.includes( 'transform' ) );

	expect( switchable.map( ( v ) => v.title ) ).toEqual( [ 'Gallery', 'Gallery Grid', 'Masonry Gallery', 'Rows Gallery', 'Mosaic Gallery' ] );

	const masonry = { photopressLayout: 'masonry', photopressColumnWidth: 250 };
	expect( switchTo( masonry, switchable[ 1 ] ) ).toEqual( { photopressLayout: undefined, photopressColumnWidth: 250, layout: { type: 'grid' } } );

	// Core's dynamic gallery is left as it is.
	expect( variations.find( ( v ) => v.name === 'dynamic-gallery' ) ).toBe( CORE_72[ 0 ] );
} );

test( 'a gallery switched to a core layout is in core\'s, whatever PhotoPress layout it kept', () => {
	expect( layoutOf( { photopressLayout: 'masonry' } ) ).toBe( 'masonry' );
	expect( layoutOf( { photopressLayout: 'masonry', layout: { type: 'flex' } } ) ).toBe( 'masonry' );
	expect( layoutOf( { photopressLayout: 'masonry', layout: { type: 'grid' } } ) ).toBe( null );
	expect( layoutOf( { photopressLayout: 'masonry', layout: { type: 'some-future-layout' } } ) ).toBe( null );
} );

for ( const [ wordpress, own ] of [ [ '7.1', [] ], [ '7.2', CORE_72 ] ] ) {
	test( `on WordPress ${ wordpress }, switching from any variation to any other names the block by the one chosen`, () => {
		const variations = variationsWith( own );
		const switchable = variations.filter( ( v ) => v.scope.includes( 'transform' ) );

		for ( const from of [ { name: 'a plain gallery', attributes: {} }, ...switchable ] ) {
			for ( const to of switchable ) {
				const attributes = switchTo( switchTo( {}, from ), to );
				const pp = to.attributes.photopressLayout;

				expect( activeOf( variations, attributes ), `${ from.name } to ${ to.name }` ).toBe( to.name );
				expect( layoutOf( attributes ) ?? undefined, `${ from.name } to ${ to.name }` ).toBe( pp );
			}
		}
	} );
}

test( 'Taxonomy Gallery is inserted in Masonry, and only it is active for a query gallery, whatever its layout', () => {
	const query = variation( 'photopress-taxonomy-gallery' );

	expect( query.scope ).toEqual( [ 'inserter' ] );
	expect( query.attributes ).toMatchObject( { photopressSource: 'query', photopressLayout: 'masonry', linkTo: 'attachment' } );

	for ( const source of [ 'query', 'archive' ] ) {
		const gallery = { photopressSource: source, photopressLayout: 'mosaic' };
		expect( registered.filter( ( v ) => v.block === 'core/gallery' && v.isActive( gallery ) ).map( ( v ) => v.name ) ).toEqual( [ 'photopress-taxonomy-gallery' ] );
	}

	// A gallery of its own images is not one.
	expect( query.isActive( { photopressLayout: 'mosaic' } ) ).toBe( false );
	expect( variation( 'photopress-mosaic' ).isActive( { photopressLayout: 'mosaic' } ) ).toBe( true );
} );

test( 'on an image taxonomy archive or search template the page\'s own images; anywhere else, those chosen', () => {
	const taxonomies = [ 'photos_keywords', 'pp_genre' ];

	expect( templateSlugOf( 'wp_template', 'twentytwentyfive//taxonomy-attachment' ) ).toBe( 'taxonomy-attachment' );
	expect( templateSlugOf( 'page', 12 ) ).toBe( '' );

	for ( const slug of [ 'taxonomy-attachment', 'taxonomy-photos_keywords', 'taxonomy-pp_genre-portrait', 'search', 'search-images' ] ) {
		expect( isImageArchiveTemplate( slug, taxonomies ), slug ).toBe( true );
		expect( sourceFor( slug, taxonomies ) ).toBe( 'archive' );
	}

	for ( const slug of [ '', 'archive', 'taxonomy', 'taxonomy-category', 'taxonomy-photos_keywordsx', 'single' ] ) {
		expect( sourceFor( slug, taxonomies ), slug ).toBe( 'query' );
	}
} );

test( 'a sentence says what it shows', () => {
	expect( summaryOf( { photopressSource: 'archive', photopressLayout: 'masonry' } ) ).toBe( 'The images of the archive or search results being viewed, in the Masonry layout, with links to more pages of them.' );
	expect( summaryOf( { photopressSource: 'query', photopressLayout: 'mosaic', photopressCount: 8, photopressTaxonomy: 'photos_keywords', photopressTerm: 3, photopressOrder: 'rand' }, { taxonomy: 'Keywords', term: 'portrait' } ) )
		.toBe( '8 images in Keywords: “portrait”, in random order, in the Mosaic layout.' );
	expect( summaryOf( { photopressSource: 'query' } ) ).toBe( 'The 12 latest images, newest first, in the Default (columns) layout.' );
} );

test( 'Child Pages Gallery is inserted in Masonry, and only it is active for a gallery of child pages', () => {
	const children = variation( 'photopress-child-pages-gallery' );

	expect( children.scope ).toEqual( [ 'inserter' ] );
	expect( children.attributes ).toMatchObject( { photopressSource: 'children', photopressLayout: 'masonry' } );

	for ( const layout of [ 'masonry', 'rows', 'mosaic', undefined ] ) {
		const attributes = { photopressSource: 'children', photopressLayout: layout };
		const active = registered.filter( ( v ) => v.block === 'core/gallery' && v.isActive( attributes ) ).map( ( v ) => v.name );

		expect( active ).toEqual( [ 'photopress-child-pages-gallery' ] );
	}
} );

test( 'a sentence says which child pages it shows', () => {
	const attributes = { photopressSource: 'children', photopressLayout: 'rows' };

	expect( childPagesSummaryOf( attributes ) ).toBe( 'The published pages under the page being viewed, each linked to it with its title, in the Rows layout.' );
	expect( childPagesSummaryOf( attributes, { total: 0, shown: 0 } ) ).toMatch( /^This page has no published pages under it yet/ );
	expect( childPagesSummaryOf( attributes, { total: 5, shown: 4 } ) ).toMatch( /^4 of the 5 pages under this one, each linked to it with its title, in the Rows layout\./ );
} );

test( 'a gallery’s caption style: its own, else hidden for Hide captions, else the Gallery tab’s', () => {
	expect( captionStyleOf( {} ) ).toBe( 'theme' );
	expect( captionStyleOf( { photopressCaptionStyle: 'below' } ) ).toBe( 'below' );
	expect( captionStyleOf( { photopressHideCaptions: true } ) ).toBe( 'hidden' );
	expect( captionStyleOf( { photopressCaptionStyle: 'theme', photopressHideCaptions: true } ) ).toBe( 'theme' );

	window.photopressCaptionStyle = 'hover';
	expect( captionStyleOf( {} ) ).toBe( 'hover' );
	expect( captionStyleOf( { photopressCaptionStyle: 'tooltip' } ) ).toBe( 'hover' );
	window.photopressCaptionStyle = 'sideways';
	expect( captionStyleOf( {} ) ).toBe( 'theme' );
	delete window.photopressCaptionStyle;
} );

test( 'the class each caption style adds, as gallery.php adds it', () => {
	expect( captionClassOf( {} ) ).toBe( '' );
	expect( captionClassOf( { photopressCaptionStyle: 'below' } ) ).toBe( 'photopress-captions-below' );
	expect( captionClassOf( { photopressCaptionStyle: 'hover' } ) ).toBe( 'photopress-captions-hover' );
	expect( captionClassOf( { photopressCaptionStyle: 'hidden' } ) ).toBe( 'photopress-hide-captions' );
	expect( captionClassOf( { photopressHideCaptions: true } ) ).toBe( 'photopress-hide-captions' );
} );
