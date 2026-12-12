/**
 * PhotoPress layouts for core/gallery: masonry, rows and mosaic.
 *
 * These are variations of the core block, not a block of their own. Core owns
 * the saved markup; PhotoPress only adds attributes that live in the block
 * comment, plus classes and CSS variables applied in the editor here and on the
 * front end by modules/gallery/gallery.php. None of it reaches the saved HTML,
 * so it cannot make a gallery invalid.
 */

/**
 * WordPress dependencies
 */
import { addFilter } from '@wordpress/hooks';
import { registerBlockVariation } from '@wordpress/blocks';
import { createHigherOrderComponent } from '@wordpress/compose';
import { useSelect } from '@wordpress/data';
import { store as coreStore } from '@wordpress/core-data';
import { InspectorControls, useBlockProps, store as blockEditorStore } from '@wordpress/block-editor';
import { ComboboxControl, PanelBody, Placeholder, RangeControl, SelectControl, TextControl, ToggleControl } from '@wordpress/components';
import { useEffect, useRef, useState } from '@wordpress/element';
import { __, sprintf } from '@wordpress/i18n';
import { gallery as galleryIcon } from '@wordpress/icons';

/**
 * Internal dependencies
 */
import { createMasonry, galleryItems } from '../shared/gallery-layout/masonry.js';
import { justify, release } from '../shared/gallery-layout/justify.js';
import { keepSettingHidden } from './hidden-setting.js';
import { CAPTION_STYLES } from '../shared/caption-styles.js';
import './style.scss';

export const LAYOUTS = {
	masonry: __( 'Masonry' ),
	rows: __( 'Rows' ),
	mosaic: __( 'Mosaic' ),
};

/*
 * The core layout (the gallery's layout.type) each PhotoPress layout is drawn
 * on. A gallery is in a PhotoPress layout only while its core layout is this
 * one: switched to another, such as WordPress 7.2's Gallery Grid, it is in
 * core's. Keep in step with gallery::LAYOUT_TYPES in modules/gallery/gallery.php.
 */
export const LAYOUT_TYPES = {
	masonry: 'flex',
	rows: 'flex',
	mosaic: 'flex',
};

// Keep in step with the attributes registered in modules/gallery/gallery.php.
const ATTRIBUTES = {
	photopressLayout: { type: 'string' },
	photopressColumnWidth: { type: 'number', default: 300 },
	photopressRowHeight: { type: 'number', default: 300 },
	photopressSlideshow: { type: 'boolean', default: false },
	photopressHideCaptions: { type: 'boolean', default: false },
	// One of CAPTION_STYLES; unset, the Gallery tab's (captionStyleOf()).
	photopressCaptionStyle: { type: 'string' },
	// Taxonomy Gallery (modules/gallery/ImageTemplates.php): "archive", the
	// archive page's images; "query", those of a term, or the latest. Child
	// Pages Gallery: "children", the child pages of the page it is on.
	photopressSource: { type: 'string' },
	photopressTaxonomy: { type: 'string' },
	photopressTerm: { type: 'number' },
	photopressCount: { type: 'number', default: 12 },
	photopressOrder: { type: 'string', default: 'date-desc' },
	// Shown above a Taxonomy Gallery's images, when on and it found some.
	photopressShowHeading: { type: 'boolean', default: false },
	// Unset: headingOf()'s, by what the gallery shows.
	photopressHeading: { type: 'string' },
	// Each image's file name and title under it, as a search result.
	photopressDetails: { type: 'boolean', default: false },
};

// The layouts turned on in the Gallery settings tab (modules/gallery/gallery.php).
const ENABLED = Array.isArray( window.photopressGalleryLayouts ) ? window.photopressGalleryLayouts : Object.keys( LAYOUTS );

const isGallery = ( name ) => name === 'core/gallery';

// The Gallery tab's caption style, for galleries without their own.
const defaultCaptionStyle = () => ( CAPTION_STYLES[ window.photopressCaptionStyle ] ? window.photopressCaptionStyle : 'theme' );

/**
 * A gallery's caption style: its own, else "hidden" for the older Hide
 * captions switch, else the Gallery tab's. As gallery.php captionStyle().
 */
export const captionStyleOf = ( attributes ) => {
	if ( CAPTION_STYLES[ attributes.photopressCaptionStyle ] ) {
		return attributes.photopressCaptionStyle;
	}

	return attributes.photopressHideCaptions ? 'hidden' : defaultCaptionStyle();
};

/** The class the caption style adds to the gallery, as gallery.php does. */
export const captionClassOf = ( attributes ) => {
	const style = captionStyleOf( attributes );

	if ( 'hidden' === style ) {
		return 'photopress-hide-captions';
	}

	return 'theme' === style ? '' : `photopress-captions-${ style }`;
};

/** A gallery's core layout type: flex when none is saved, as core renders it. */
export const layoutTypeOf = ( attributes ) => {
	const type = attributes.layout?.type;

	return 'string' === typeof type && type ? type : 'flex';
};

/** A gallery's PhotoPress layout, or null: set, and drawn on the core layout it needs. */
export const layoutOf = ( attributes ) => {
	const layout = attributes.photopressLayout;

	return LAYOUTS[ layout ] && LAYOUT_TYPES[ layout ] === layoutTypeOf( attributes ) ? layout : null;
};

/** The name of a gallery's layout, for the sentence saying what it shows. */
const layoutNameOf = ( attributes ) =>
	LAYOUTS[ layoutOf( attributes ) ] || ( 'grid' === layoutTypeOf( attributes ) ? __( 'Grid' ) : __( 'Default (columns)' ) );

/** The attributes that put a gallery in a PhotoPress layout: it, and the core layout it needs. */
export const layoutAttributes = ( layout ) => ( { photopressLayout: layout, layout: { type: LAYOUT_TYPES[ layout ] } } );

/** A Taxonomy Gallery: its images are found when the page is viewed. */
export const isTaxonomyGallery = ( attributes ) => [ 'archive', 'query' ].includes( attributes.photopressSource );

/** A Child Pages Gallery: the child pages of the page it is on, found when it is viewed. */
export const isChildPagesGallery = ( attributes ) => 'children' === attributes.photopressSource;

/** A gallery whose images are found when the page is viewed, rather than saved in it. */
const isSourcedGallery = ( attributes ) => isTaxonomyGallery( attributes ) || isChildPagesGallery( attributes );

/** The slug of the template being edited, or '' when it is not a template. */
export const templateSlugOf = ( postType, postId ) =>
	'wp_template' === postType && 'string' === typeof postId ? postId.split( '//' ).pop() : '';

/**
 * Whether a template shows the images of the page's own query: an image
 * taxonomy's archive (PhotoPress's taxonomy-attachment, or the theme's for
 * one of them), or search results, which list images while they are in
 * search (modules/search).
 *
 * @param {string}   slug       The template's.
 * @param {string[]} taxonomies The image taxonomies.
 */
export const isImageArchiveTemplate = ( slug, taxonomies ) =>
	[ 'taxonomy-attachment', 'search', 'search-images' ].includes( slug ) || taxonomies.some( ( tax ) => slug === `taxonomy-${ tax }` || slug.startsWith( `taxonomy-${ tax }-` ) );

/**
 * Where a Taxonomy Gallery finds its images: on an image taxonomy's
 * archive template, the archive's; anywhere else, those chosen.
 */
export const sourceFor = ( slug, taxonomies ) => ( isImageArchiveTemplate( slug, taxonomies ) ? 'archive' : 'query' );

const ORDERS = {
	'date-desc': __( 'newest first' ),
	'date-asc': __( 'oldest first' ),
	title: __( 'by title' ),
	rand: __( 'in random order' ),
};

/**
 * A sourced gallery's heading: the one set, or "Pages" for a Child Pages
 * Gallery and "Images" for a Taxonomy Gallery (ImageTemplates::headingOf()).
 *
 * @param {Object} attributes The gallery's.
 */
export function headingOf( attributes ) {
	return attributes.photopressHeading ?? ( 'children' === attributes.photopressSource ? __( 'Pages' ) : __( 'Images' ) );
}

/**
 * What a Taxonomy Gallery shows, in a sentence.
 *
 * @param {Object} attributes The gallery's.
 * @param {Object} names      taxonomy (its name) and term (its name), when chosen.
 */
export function summaryOf( attributes, names = {} ) {
	const layout = layoutNameOf( attributes );

	if ( 'archive' === attributes.photopressSource ) {
		/* translators: %s: a gallery layout, such as Masonry. */
		return sprintf( __( 'The images of the archive or search results being viewed, in the %s layout, with links to more pages of them.' ), layout );
	}

	const count = attributes.photopressCount || 12;
	const order = ORDERS[ attributes.photopressOrder ] || ORDERS[ 'date-desc' ];

	if ( attributes.photopressTerm && names.term ) {
		/* translators: 1: a number of images, 2: a taxonomy, such as Keywords, 3: a term, 4: an order, such as newest first, 5: a gallery layout. */
		return sprintf( __( '%1$d images in %2$s: “%3$s”, %4$s, in the %5$s layout.' ), count, names.taxonomy || attributes.photopressTaxonomy, names.term, order, layout );
	}

	/* translators: 1: a number of images, 2: an order, such as newest first, 3: a gallery layout. */
	return sprintf( __( 'The %1$d latest images, %2$s, in the %3$s layout.' ), count, order, layout );
}

/*
 * WordPress's own gallery, in columns, for the variation switcher only: the
 * way back from a PhotoPress layout before WordPress 7.2, whose gallery has
 * no variation for it. Active when no PhotoPress layout is, with core's own
 * title, icon and description, so a plain gallery shows as it did.
 */
export const PLAIN_GALLERY = {
	name: 'photopress-columns',
	title: __( 'Gallery' ),
	description: __( 'Display multiple images in a rich gallery.' ),
	icon: galleryIcon,
	attributes: { photopressLayout: undefined },
	isActive: ( attributes ) => ! layoutOf( attributes ) && ! isSourcedGallery( attributes ),
	scope: [ 'transform' ],
};

/**
 * The gallery's own variations, made to work with PhotoPress's.
 *
 * WordPress 7.2's gallery has a variation for each of its layouts (Gallery,
 * Gallery Grid), each setting the core layout. The switcher applies only a
 * variation's attributes, so each of these also clears the PhotoPress
 * layout. The editor names a block by the first variation active, and the
 * block's own come first, so none of these is active while a PhotoPress
 * layout or source is. Without them, PLAIN_GALLERY is the way back.
 *
 * @param {Object[]} variations The block's own.
 */
export function withLayoutVariations( variations = [] ) {
	let coreLayouts = false;

	const adopted = variations.map( ( variation ) => {
		if ( ! variation.attributes?.layout || 'function' !== typeof variation.isActive ) {
			return variation;
		}

		coreLayouts = true;
		const { isActive } = variation;

		return {
			...variation,
			attributes: { ...variation.attributes, photopressLayout: undefined },
			isActive: ( attributes, variationAttributes ) => ! layoutOf( attributes ) && ! isSourcedGallery( attributes ) && isActive( attributes, variationAttributes ),
		};
	} );

	return coreLayouts ? adopted : [ ...adopted, PLAIN_GALLERY ];
}

/*
 * Register the attributes, without which the editor drops them from the
 * block comment the next time the post is saved, and fit core's variations.
 */
addFilter( 'blocks.registerBlockType', 'photopress/gallery-layouts/attributes', ( settings, name ) => {
	if ( ! isGallery( name ) ) {
		return settings;
	}

	return {
		...settings,
		attributes: { ...settings.attributes, ...ATTRIBUTES },
		variations: withLayoutVariations( settings.variations ),
	};
} );

Object.entries( LAYOUTS ).filter( ( [ layout ] ) => ENABLED.includes( layout ) ).forEach( ( [ layout, label ] ) => {
	registerBlockVariation( 'core/gallery', {
		name: `photopress-${ layout }`,
		/* translators: %s: gallery layout name, e.g. Masonry. */
		title: `${ label } ${ __( 'Gallery' ) }`,
		description: __( 'A PhotoPress gallery layout.' ),
		icon: galleryIcon,
		keywords: [ 'photopress', label.toLowerCase() ],
		attributes: layoutAttributes( layout ),
		// Recognized by its attributes alone, so editing the CSS classes or
		// the block style cannot turn it back into a plain gallery.
		isActive: ( attributes ) => layout === layoutOf( attributes ) && ! isSourcedGallery( attributes ),
		scope: [ 'inserter', 'transform' ],
	} );
} );

/*
 * Taxonomy Gallery: a gallery whose images are found when the page is viewed,
 * like core's Query Loop. On an image taxonomy's archive template, the
 * archive's, with links to more pages of them; anywhere else, those of a
 * chosen taxonomy term, or the latest. It saves no images; the server fills
 * it (modules/gallery/ImageTemplates.php), in whichever layout is chosen.
 */
registerBlockVariation( 'core/gallery', {
	name: 'photopress-taxonomy-gallery',
	title: __( 'Taxonomy Gallery' ),
	description: __( 'A gallery of images found when the page is viewed: those of a keyword, a camera or another term, or the latest; on an image archive template, the archive’s. In a PhotoPress layout.' ),
	icon: galleryIcon,
	keywords: [ 'photopress', 'query', 'archive', 'taxonomy', 'keyword', 'latest' ],
	attributes: {
		photopressSource: 'query',
		photopressLayout: ENABLED[ 0 ],
		photopressCount: 12,
		linkTo: 'attachment',
		sizeSlug: 'large',
		photopressHideCaptions: true,
		align: 'wide',
	},
	isActive: isTaxonomyGallery,
	scope: [ 'inserter' ],
} );

/*
 * Child Pages Gallery: the published child pages of the page it is on, each
 * as its featured image (or the first image of its first gallery), linked to
 * it, with its title as the caption. Like Taxonomy Gallery, it saves no
 * images; the server fills it (modules/gallery/ImageTemplates.php).
 */
registerBlockVariation( 'core/gallery', {
	name: 'photopress-child-pages-gallery',
	title: __( 'Child Pages Gallery' ),
	description: __( 'The pages under this one, each as its featured image or the first image of its gallery, linked to it with its title. In a PhotoPress layout.' ),
	icon: galleryIcon,
	keywords: [ 'photopress', 'child pages', 'subpages', 'pages' ],
	attributes: {
		photopressSource: 'children',
		photopressLayout: ENABLED[ 0 ],
		sizeSlug: 'large',
		align: 'wide',
	},
	isActive: isChildPagesGallery,
	scope: [ 'inserter' ],
} );


/*
 * Runs Masonry on the gallery in the editor canvas. Rendered next to the block
 * as a hidden element, which gives access to the canvas document.
 */
function MasonryPreview( { clientId, columnWidth, gap } ) {
	const ref = useRef();

	useEffect( () => {
		const doc = ref.current.ownerDocument;
		const view = doc.defaultView;
		const figure = doc.getElementById( `block-${ clientId }` );

		if ( ! figure ) {
			return;
		}

		const masonry = createMasonry( figure, columnWidth );

		if ( ! masonry ) {
			return;
		}

		let frame = null;
		const schedule = () => {
			if ( frame === null ) {
				frame = view.requestAnimationFrame( () => {
					frame = null;
					masonry.layout();
				} );
			}
		};

		// Lay out again as images load (items resize), as the canvas width
		// changes, and as images are added, removed or reordered.
		const resizes = new view.ResizeObserver( schedule );
		const observeChildren = () => {
			resizes.observe( figure.parentNode );
			Array.from( figure.children ).forEach( ( el ) => resizes.observe( el ) );
			// A wrapped item (galleryItems) has no box of its own to observe.
			galleryItems( figure ).forEach( ( el ) => resizes.observe( el ) );
		};
		const mutations = new view.MutationObserver( () => {
			observeChildren();
			schedule();
		} );

		observeChildren();
		mutations.observe( figure, { childList: true } );

		return () => {
			resizes.disconnect();
			mutations.disconnect();
			if ( frame !== null ) {
				view.cancelAnimationFrame( frame );
			}
			masonry.destroy();
		};
	}, [ clientId, columnWidth, gap ] );

	return <span ref={ ref } hidden />;
}

/*
 * Lays out the mosaic in the editor with the same justify() the front end
 * uses. Each image's aspect ratio comes from its attachment's stored size, as
 * it does in modules/gallery/gallery.php. Rendered next to the block like
 * MasonryPreview.
 */
function MosaicPreview( { clientId, rowHeight, gap } ) {
	const ref = useRef();
	const schedule = useRef( () => {} );

	// "innerClientId:ratio" pairs as one string, so the effect below reruns
	// only when an image or its size changes. The sizes come in one request
	// per hundred images (core's Image block fetches its attachment only
	// once selected), by ID order, so reordering asks for nothing new.
	const ratios = useSelect( ( select ) => {
		const images = select( blockEditorStore ).getBlocks( clientId );
		const ids = [ ...new Set( images.map( ( image ) => image.attributes.id ).filter( Boolean ) ) ].sort( ( a, b ) => a - b );
		const sizes = {};

		for ( let i = 0; i < ids.length; i += 100 ) {
			( select( coreStore ).getEntityRecords( 'postType', 'attachment', {
				include: ids.slice( i, i + 100 ),
				per_page: 100,
				context: 'view',
				_fields: 'id,media_details',
			} ) || [] ).forEach( ( media ) => {
				sizes[ media.id ] = media.media_details || {};
			} );
		}

		return images.map( ( image ) => {
			const { width, height } = sizes[ image.attributes.id ] || {};

			return `${ image.clientId }:${ width && height ? ( width / height ).toFixed( 4 ) : '' }`;
		} ).join( ',' );
	}, [ clientId ] );

	useEffect( () => {
		const doc = ref.current.ownerDocument;
		const view = doc.defaultView;
		const figure = doc.getElementById( `block-${ clientId }` );

		if ( ! figure ) {
			return;
		}

		let frame = null;
		schedule.current = () => {
			if ( frame === null ) {
				frame = view.requestAnimationFrame( () => {
					frame = null;
					justify( figure, rowHeight );
				} );
			}
		};

		// Lay out again as the canvas width changes and as images are added,
		// removed, reordered or replaced. Not as its height changes: each
		// layout changes the height, and it would lay out again.
		let width = null;
		const resizes = new view.ResizeObserver( ( [ entry ] ) => {
			if ( entry.contentRect.width !== width ) {
				width = entry.contentRect.width;
				schedule.current();
			}
		} );
		const mutations = new view.MutationObserver( () => schedule.current() );

		resizes.observe( figure.parentNode );
		mutations.observe( figure, { childList: true } );

		return () => {
			resizes.disconnect();
			mutations.disconnect();
			if ( frame !== null ) {
				view.cancelAnimationFrame( frame );
			}
			schedule.current = () => {};
			release( figure );
		};
	}, [ clientId, rowHeight, gap ] );

	// The ratios, set without undoing the layout.
	useEffect( () => {
		const doc = ref.current.ownerDocument;

		ratios.split( ',' ).forEach( ( pair ) => {
			const [ imageId, ratio ] = pair.split( ':' );
			const item = doc.getElementById( `block-${ imageId }` );

			if ( item && ratio ) {
				item.style.setProperty( '--pp-ar', ratio );
			}
		} );

		schedule.current();
	}, [ clientId, rowHeight, gap, ratios ] );

	return <span ref={ ref } hidden />;
}

const IMAGE_LINKS = [
	{ value: 'attachment', label: __( 'Image page' ) },
	{ value: 'media', label: __( 'Image file' ) },
	{ value: 'none', label: __( 'None' ) },
];

const IMAGE_SIZES = [
	{ value: 'medium', label: __( 'Medium' ) },
	{ value: 'large', label: __( 'Large' ) },
	{ value: 'full', label: __( 'Full size' ) },
];

/**
 * The term of an image taxonomy, found as its name is typed.
 */
function TermPicker( { taxonomy, value, onChange } ) {
	const [ search, setSearch ] = useState( '' );
	const { found, current } = useSelect( ( select ) => {
		const store = select( coreStore );
		return {
			found: store.getEntityRecords( 'taxonomy', taxonomy, { search, per_page: 20, context: 'view' } ) || [],
			current: value ? store.getEntityRecord( 'taxonomy', taxonomy, value, { context: 'view' } ) : null,
		};
	}, [ taxonomy, search, value ] );

	const options = [ ...( current ? [ current ] : [] ), ...found.filter( ( t ) => ! current || t.id !== current.id ) ]
		.map( ( t ) => ( { value: String( t.id ), label: t.name } ) );

	return (
		<ComboboxControl
			__nextHasNoMarginBottom
			label={ __( 'Term' ) }
			help={ __( 'Type to find one. None chosen: the latest images of any term.' ) }
			value={ value ? String( value ) : null }
			options={ options }
			onFilterValueChange={ setSearch }
			onChange={ ( next ) => onChange( next ? Number( next ) : undefined ) }
		/>
	);
}

/**
 * Taxonomy Gallery in the editor: there are no images to show until the page is
 * viewed, so a sentence saying what it will show, in place of core's
 * gallery, which would offer to add images; its source, set from where it
 * is; and the settings of the images it finds.
 */
function TaxonomyGalleryEdit( { attributes, setAttributes } ) {
	const { slug, taxonomies } = useSelect( ( select ) => {
		const editor = select( 'core/editor' );
		return {
			slug: templateSlugOf( editor?.getCurrentPostType?.(), editor?.getCurrentPostId?.() ),
			// Not those for the admin only.
			taxonomies: ( select( coreStore ).getTaxonomies( { type: 'attachment', per_page: -1, context: 'view' } ) || [] ).filter( ( t ) => false !== t.photopress_public ),
		};
	}, [] );

	const source = sourceFor( slug, taxonomies.map( ( t ) => t.slug ) );
	const taxonomy = taxonomies.find( ( t ) => t.slug === attributes.photopressTaxonomy );
	const term = useSelect( ( select ) => ( taxonomy && attributes.photopressTerm ? select( coreStore ).getEntityRecord( 'taxonomy', taxonomy.slug, attributes.photopressTerm, { context: 'view' } ) : null ), [ taxonomy, attributes.photopressTerm ] );

	// Where it is decides: a gallery moved between an archive template and
	// anywhere else follows.
	useEffect( () => {
		if ( source !== attributes.photopressSource ) {
			setAttributes( { photopressSource: source } );
		}
	}, [ source, attributes.photopressSource ] );

	return (
		<>
			<div { ...useBlockProps() }>
				{ attributes.photopressShowHeading && headingOf( attributes ) && <h2 className="wp-block-heading photopress-gallery-heading">{ headingOf( attributes ) }</h2> }
				<Placeholder icon={ galleryIcon } label={ __( 'Taxonomy Gallery' ) } instructions={ summaryOf( { ...attributes, photopressSource: source }, { taxonomy: taxonomy?.name, term: term?.name } ) } />
			</div>
			<InspectorControls>
				<PanelBody title={ __( 'Images' ) }>
					<ToggleControl
						__nextHasNoMarginBottom
						label={ __( 'Show heading' ) }
						help={ __( 'Above the images, when there are some.' ) }
						checked={ !! attributes.photopressShowHeading }
						onChange={ ( value ) => setAttributes( { photopressShowHeading: value } ) }
					/>
					{ attributes.photopressShowHeading && (
						<TextControl __nextHasNoMarginBottom label={ __( 'Heading' ) } value={ headingOf( attributes ) } onChange={ ( value ) => setAttributes( { photopressHeading: value } ) } />
					) }
					<ToggleControl
						__nextHasNoMarginBottom
						label={ __( 'File name and title' ) }
						help={ __( 'Under each image, in place of its caption.' ) }
						checked={ !! attributes.photopressDetails }
						onChange={ ( value ) => setAttributes( { photopressDetails: value } ) }
					/>
					{ 'query' === source && (
						<>
							<SelectControl
								__nextHasNoMarginBottom
								label={ __( 'Taxonomy' ) }
								value={ attributes.photopressTaxonomy || '' }
								options={ [ { value: '', label: __( 'Any (the latest images)' ) }, ...taxonomies.map( ( t ) => ( { value: t.slug, label: t.name } ) ) ] }
								onChange={ ( value ) => setAttributes( { photopressTaxonomy: value || undefined, photopressTerm: undefined } ) }
							/>
							{ taxonomy && (
								<TermPicker taxonomy={ taxonomy.slug } value={ attributes.photopressTerm } onChange={ ( value ) => setAttributes( { photopressTerm: value } ) } />
							) }
							<RangeControl __nextHasNoMarginBottom label={ __( 'Number of images' ) } value={ attributes.photopressCount || 12 } min={ 1 } max={ 100 } onChange={ ( value ) => setAttributes( { photopressCount: value } ) } />
							<SelectControl
								__nextHasNoMarginBottom
								label={ __( 'Order' ) }
								value={ attributes.photopressOrder || 'date-desc' }
								options={ Object.entries( ORDERS ).map( ( [ value, label ] ) => ( { value, label: label.charAt( 0 ).toUpperCase() + label.slice( 1 ) } ) ) }
								onChange={ ( value ) => setAttributes( { photopressOrder: value } ) }
							/>
						</>
					) }
					{ 'archive' === source && <p className="components-base-control__help">{ __( 'On an image archive template, the images of the archive page being viewed.' ) }</p> }
					<SelectControl __nextHasNoMarginBottom label={ __( 'Link to' ) } value={ attributes.linkTo || 'attachment' } options={ IMAGE_LINKS } onChange={ ( value ) => setAttributes( { linkTo: value } ) } />
					<SelectControl __nextHasNoMarginBottom label={ __( 'Image size' ) } value={ attributes.sizeSlug || 'large' } options={ IMAGE_SIZES } onChange={ ( value ) => setAttributes( { sizeSlug: value } ) } />
				</PanelBody>
			</InspectorControls>
		</>
	);
}

/**
 * What a Child Pages Gallery shows, in a sentence.
 *
 * @param {Object}      attributes The gallery's.
 * @param {Object|null} pages      total and shown (with an image), when known.
 */
export function childPagesSummaryOf( attributes, pages = null ) {
	const layout = layoutNameOf( attributes );

	if ( ! pages ) {
		/* translators: %s: a gallery layout, such as Masonry. */
		return sprintf( __( 'The published pages under the page being viewed, each linked to it with its title, in the %s layout.' ), layout );
	}

	if ( ! pages.total ) {
		return __( 'This page has no published pages under it yet. Pages added under it will show here.' );
	}

	/* translators: 1: a number of pages shown, 2: the number of pages under this one, 3: a gallery layout. */
	return sprintf( __( '%1$d of the %2$d pages under this one, each linked to it with its title, in the %3$s layout. A page shows its featured image, or else the first image of its gallery; one with neither is left out.' ), pages.shown, pages.total, layout );
}

function ChildPagesGalleryEdit( { attributes, setAttributes } ) {
	const pages = useSelect( ( select ) => {
		const editor = select( 'core/editor' );
		const postType = editor?.getCurrentPostType?.();
		const postId = editor?.getCurrentPostId?.();

		// In a template there is no page yet to count under.
		if ( ! postType || 'number' !== typeof postId ) {
			return null;
		}

		const children = select( coreStore ).getEntityRecords( 'postType', postType, { parent: postId, status: 'publish', per_page: 100, _fields: 'id,featured_media,content.rendered' } );

		if ( ! Array.isArray( children ) ) {
			return null;
		}

		// A gallery in its content may give it an image; the server decides.
		const shown = children.filter( ( child ) => child.featured_media || /\b(wp-block-gallery|photopress-gallery)\b/.test( child.content?.rendered || '' ) ).length;

		return { total: children.length, shown };
	}, [] );

	return (
		<>
			<div { ...useBlockProps() }>
				{ attributes.photopressShowHeading && headingOf( attributes ) && <h2 className="wp-block-heading photopress-gallery-heading">{ headingOf( attributes ) }</h2> }
				<Placeholder icon={ galleryIcon } label={ __( 'Child Pages Gallery' ) } instructions={ childPagesSummaryOf( attributes, pages ) } />
			</div>
			<InspectorControls>
				<PanelBody title={ __( 'Pages' ) }>
					<ToggleControl
						__nextHasNoMarginBottom
						label={ __( 'Show heading' ) }
						help={ __( 'Above the pages, when there are some.' ) }
						checked={ !! attributes.photopressShowHeading }
						onChange={ ( value ) => setAttributes( { photopressShowHeading: value } ) }
					/>
					{ attributes.photopressShowHeading && (
						<TextControl __nextHasNoMarginBottom label={ __( 'Heading' ) } value={ headingOf( attributes ) } onChange={ ( value ) => setAttributes( { photopressHeading: value } ) } />
					) }
					<SelectControl __nextHasNoMarginBottom label={ __( 'Image size' ) } value={ attributes.sizeSlug || 'large' } options={ IMAGE_SIZES } onChange={ ( value ) => setAttributes( { sizeSlug: value } ) } />
				</PanelBody>
			</InspectorControls>
		</>
	);
}

const withLayoutControls = createHigherOrderComponent( ( BlockEdit ) => ( props ) => {
	if ( ! isGallery( props.name ) ) {
		return <BlockEdit { ...props } />;
	}

	const { attributes, setAttributes, clientId } = props;
	const layout = layoutOf( attributes );
	// An empty gallery renders the media placeholder in place of the images;
	// Masonry must leave that alone.
	const imageCount = useSelect( ( select ) => select( blockEditorStore ).getBlockCount( clientId ), [ clientId ] );

	// Core's Columns does nothing under a PhotoPress layout: hidden while
	// this gallery is the one whose settings show.
	const hidesColumns = !! layout && !! props.isSelected;
	useEffect( () => ( hidesColumns ? keepSettingHidden( document, __( 'Columns' ) ) : undefined ), [ hidesColumns ] );

	return (
		<>
			{ isTaxonomyGallery( attributes ) && <TaxonomyGalleryEdit attributes={ attributes } setAttributes={ setAttributes } /> }
			{ isChildPagesGallery( attributes ) && <ChildPagesGalleryEdit attributes={ attributes } setAttributes={ setAttributes } /> }
			{ ! isSourcedGallery( attributes ) && <BlockEdit { ...props } /> }
			<InspectorControls>
				<PanelBody title={ __( 'PhotoPress' ) }>
					<SelectControl
						__nextHasNoMarginBottom
						label={ __( 'Layout' ) }
						value={ layout || '' }
						options={ [
							{ label: __( 'Default (columns)' ), value: '' },
							// A gallery keeps a layout turned off since it was chosen.
							...Object.entries( LAYOUTS )
								.filter( ( [ value ] ) => ENABLED.includes( value ) || value === layout )
								.map( ( [ value, label ] ) => ( { value, label } ) ),
						] }
						onChange={ ( value ) => setAttributes( value ? layoutAttributes( value ) : { photopressLayout: undefined } ) }
					/>
					{ layout === 'masonry' && (
						<RangeControl
							__nextHasNoMarginBottom
							label={ __( 'Column width' ) }
							value={ attributes.photopressColumnWidth }
							onChange={ ( value ) => setAttributes( { photopressColumnWidth: value } ) }
							min={ 100 }
							max={ 800 }
						/>
					) }
					{ ( layout === 'rows' || layout === 'mosaic' ) && (
						<RangeControl
							__nextHasNoMarginBottom
							label={ __( 'Row height' ) }
							value={ attributes.photopressRowHeight }
							onChange={ ( value ) => setAttributes( { photopressRowHeight: value } ) }
							min={ 100 }
							max={ 800 }
						/>
					) }
					{ /* Both work with any layout, including core's own columns. */ }
					<ToggleControl
						__nextHasNoMarginBottom
						label={ __( 'Slideshow' ) }
						help={ __( 'Open a slideshow when an image is clicked.' ) }
						checked={ !! attributes.photopressSlideshow }
						onChange={ ( value ) => setAttributes( { photopressSlideshow: value } ) }
					/>
					<SelectControl
						__nextHasNoMarginBottom
						label={ __( 'Captions' ) }
						help={ __( 'How the images’ captions are shown. Hidden, they are kept but not shown. On hover, they show under the images on touch screens.' ) }
						value={ CAPTION_STYLES[ attributes.photopressCaptionStyle ] ? attributes.photopressCaptionStyle : ( attributes.photopressHideCaptions ? 'hidden' : '' ) }
						options={ [
							/* translators: %s: the caption style set in PhotoPress's Gallery settings. */
							{ value: '', label: sprintf( __( 'Default (%s)' ), CAPTION_STYLES[ defaultCaptionStyle() ] ) },
							...Object.entries( CAPTION_STYLES ).map( ( [ value, label ] ) => ( { value, label } ) ),
						] }
						onChange={ ( value ) => setAttributes( { photopressCaptionStyle: value || undefined, photopressHideCaptions: false } ) }
					/>
				</PanelBody>
			</InspectorControls>
			{ layout === 'masonry' && imageCount > 0 && (
				<MasonryPreview
					clientId={ clientId }
					columnWidth={ attributes.photopressColumnWidth }
					gap={ JSON.stringify( attributes.style?.spacing?.blockGap ) }
				/>
			) }
			{ layout === 'mosaic' && imageCount > 0 && (
				<MosaicPreview
					clientId={ clientId }
					rowHeight={ attributes.photopressRowHeight }
					gap={ JSON.stringify( attributes.style?.spacing?.blockGap ) }
				/>
			) }
		</>
	);
}, 'withPhotoPressLayoutControls' );

addFilter( 'editor.BlockEdit', 'photopress/gallery-layouts/controls', withLayoutControls );

/*
 * The same classes and CSS variables the PHP adds on the front end, applied to
 * the block wrapper in the editor.
 */
const withLayoutClasses = createHigherOrderComponent( ( BlockListBlock ) => ( props ) => {
	if ( ! isGallery( props.name ) ) {
		return <BlockListBlock { ...props } />;
	}

	const layout = layoutOf( props.attributes );
	const captionClass = captionClassOf( props.attributes );

	if ( ! layout && ! captionClass ) {
		return <BlockListBlock { ...props } />;
	}

	const wrapperProps = props.wrapperProps || {};
	const className = [
		props.className,
		layout && 'photopress-layout',
		layout && `photopress-layout-${ layout }`,
		captionClass,
	].filter( Boolean ).join( ' ' );

	if ( ! layout ) {
		return <BlockListBlock { ...props } className={ className } />;
	}

	return (
		<BlockListBlock
			{ ...props }
			className={ className }
			wrapperProps={ {
				...wrapperProps,
				style: {
					...wrapperProps.style,
					'--pp-column-width': props.attributes.photopressColumnWidth + 'px',
					'--pp-row-height': props.attributes.photopressRowHeight + 'px',
				},
			} }
		/>
	);
}, 'withPhotoPressLayoutClasses' );

addFilter( 'editor.BlockListBlock', 'photopress/gallery-layouts/classes', withLayoutClasses );
