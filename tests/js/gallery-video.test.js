import { test, expect, vi } from 'vitest';
import { applyFilters } from '@wordpress/hooks';

/*
 * The block editor's store, as the gallery's media window finds it: a gallery
 * selected, with an image, a video and an image.
 */
const store = {
	selected: 'gallery',
	blocks: [],
	getSelectedBlockClientId: () => store.selected,
	getBlockName: ( id ) => ( id === 'gallery' ? 'core/gallery' : 'core/image' ),
	getBlockParentsByBlockName: () => [ 'gallery' ],
	getBlocks: () => store.blocks,
};

vi.mock( '@wordpress/data', () => ( { select: () => store } ) );

/**
 * Internal dependencies
 */
const { keepGalleryVideos } = await import( '../../src/variations/gallery-video' );

const image = ( id ) => ( { name: 'core/image', attributes: { id } } );
const video = ( id ) => ( { name: 'core/video', attributes: { id, src: `https://example.com/${ id }.mp4` } } );
const ids = ( selection ) => selection.map( ( media ) => media.id );

test( 'a video the window left out goes back in its place', () => {
	const blocks = [ image( 1 ), video( 2 ), image( 3 ) ];

	expect( ids( keepGalleryVideos( [ { id: 1 }, { id: 3 } ], blocks, [ 1, 2, 3 ] ) ) ).toEqual( [ 1, 2, 3 ] );
} );

test( 'it is given as an item the gallery keeps: its ID, its file, and no image warning', () => {
	const [ , kept ] = keepGalleryVideos( [ { id: 1 } ], [ image( 1 ), video( 2 ) ], [ 1, 2 ] );

	expect( kept ).toEqual( { id: 2, url: 'https://example.com/2.mp4', type: 'image' } );
} );

test( 'a first video goes first, and images added after it keep their order', () => {
	const blocks = [ video( 2 ), image( 1 ), image( 3 ) ];

	expect( ids( keepGalleryVideos( [ { id: 1 }, { id: 3 }, { id: 9 } ], blocks, [ 2, 1, 3 ] ) ) ).toEqual( [ 2, 1, 3, 9 ] );
} );

test( 'with the image before it removed in the window, it goes after the nearest one still there', () => {
	const blocks = [ image( 1 ), image( 3 ), video( 2 ), image( 4 ) ];

	expect( ids( keepGalleryVideos( [ { id: 1 }, { id: 4 } ], blocks, [ 1, 3, 2, 4 ] ) ) ).toEqual( [ 1, 2, 4 ] );
} );

test( 'a video already in the selection, or not among the items the window opened with, is left as it is', () => {
	const blocks = [ image( 1 ), video( 2 ), video( 5 ) ];

	expect( ids( keepGalleryVideos( [ { id: 2 }, { id: 1 } ], blocks, [ 1, 2 ] ) ) ).toEqual( [ 2, 1 ] );
} );

test( 'anything but a list is passed through', () => {
	const single = { id: 1 };

	expect( keepGalleryVideos( single, [ video( 2 ) ], [ 2 ] ) ).toBe( single );
} );

test( 'the media window of a gallery gets its videos back; any other is left alone', () => {
	const MediaUpload = () => null;
	const Filtered = applyFilters( 'editor.MediaUpload', MediaUpload );
	const onSelect = vi.fn();

	// An Image block's Replace: one image, not a gallery.
	const single = Filtered( { allowedTypes: [ 'image' ], onSelect, value: 1 } );
	expect( single.props.onSelect ).toBe( onSelect );

	store.blocks = [ image( 1 ), video( 2 ), image( 3 ) ];
	const gallery = Filtered( { gallery: true, multiple: true, addToGallery: true, allowedTypes: [ 'image' ], onSelect, value: [ 1, 2, 3 ] } );
	gallery.props.onSelect( [ { id: 1 }, { id: 3 }, { id: 7 } ] );

	expect( ids( onSelect.mock.calls[ 0 ][ 0 ] ) ).toEqual( [ 1, 2, 3, 7 ] );
} );
