/**
 * Videos in core/gallery: the Video block may be added to a gallery, beside
 * its images, through the documented allowedBlocks of block.json, which
 * plugins may extend with the blocks.registerBlockType filter.
 *
 * A Gallery Slideshow shows each video as a slide that plays on a press
 * (modules/gallery/GallerySlideshow.php). In the gallery itself the video is
 * sized as an image is (src/variations/style.scss).
 */

import { addFilter } from '@wordpress/hooks';
import { select } from '@wordpress/data';

addFilter( 'blocks.registerBlockType', 'photopress/gallery-video/allowed-blocks', ( settings, name ) => {
	if ( name !== 'core/gallery' || ! Array.isArray( settings.allowedBlocks ) || settings.allowedBlocks.includes( 'core/video' ) ) {
		return settings;
	}

	return { ...settings, allowedBlocks: [ ...settings.allowedBlocks, 'core/video' ] };
} );

/**
 * The selection the gallery's media window hands back, with the gallery's
 * videos put back in it.
 *
 * The gallery's Add button opens the media window with the gallery's items,
 * but the window loads images only (getAttachmentsCollection in
 * @wordpress/media-utils), and the gallery then keeps only the blocks in the
 * selection (updateImages in the core/gallery block): its videos would be
 * removed. Each video the window was opened with and that is missing goes
 * back after the nearest block before it that is still in the selection, or
 * first.
 *
 * @param {Object[]} selection The media chosen, in order.
 * @param {Object[]} blocks    The gallery's inner blocks.
 * @param {number[]} opened    The IDs the window was opened with.
 * @return {Object[]} The selection, with those videos.
 */
export function keepGalleryVideos( selection, blocks, opened ) {
	if ( ! Array.isArray( selection ) || ! Array.isArray( opened ) ) {
		return selection;
	}

	const result = [ ...selection ];
	const indexOf = ( id ) => result.findIndex( ( media ) => media?.id === id );

	blocks.forEach( ( block, i ) => {
		const id = block.attributes?.id;

		if ( block.name !== 'core/video' || ! id || ! opened.includes( id ) || indexOf( id ) >= 0 ) {
			return;
		}

		let at = 0;
		for ( let j = i - 1; j >= 0; j-- ) {
			const before = indexOf( blocks[ j ].attributes?.id );

			if ( before >= 0 ) {
				at = before + 1;
				break;
			}
		}

		// The gallery keeps the block of an ID it already has; "image" only
		// spares this item its warning that every file must be an image.
		result.splice( at, 0, { id, url: block.attributes.src, type: 'image' } );
	} );

	return result;
}

// The gallery the media window is open for: the selected gallery, or the
// gallery of the selected block.
function selectedGallery() {
	const editor = select( 'core/block-editor' );
	const selected = editor.getSelectedBlockClientId();

	if ( ! selected ) {
		return null;
	}

	if ( editor.getBlockName( selected ) === 'core/gallery' ) {
		return selected;
	}

	return editor.getBlockParentsByBlockName( selected, 'core/gallery', true )[ 0 ] ?? null;
}

// Only the gallery's own media window: core/gallery opens it with gallery and
// multiple (MediaReplaceFlow and MediaPlaceholder, images only), and the IDs
// of the gallery's items as its value. Priority 20, after the editor puts its
// media library in (at 10), so that this wraps it.
addFilter(
	'editor.MediaUpload',
	'photopress/gallery-video/keep-videos',
	( MediaUpload ) => ( props ) => {
		if ( ! props.gallery || ! props.multiple || ! Array.isArray( props.value ) || ! props.value.length ) {
			return <MediaUpload { ...props } />;
		}

		const onSelect = ( selection ) => {
			const gallery = selectedGallery();
			const blocks = gallery ? select( 'core/block-editor' ).getBlocks( gallery ) : [];

			props.onSelect( keepGalleryVideos( selection, blocks, props.value ) );
		};

		return <MediaUpload { ...props } onSelect={ onSelect } />;
	},
	20
);
