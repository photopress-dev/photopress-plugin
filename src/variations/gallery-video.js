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

addFilter( 'blocks.registerBlockType', 'photopress/gallery-video/allowed-blocks', ( settings, name ) => {
	if ( name !== 'core/gallery' || ! Array.isArray( settings.allowedBlocks ) || settings.allowedBlocks.includes( 'core/video' ) ) {
		return settings;
	}

	return { ...settings, allowedBlocks: [ ...settings.allowedBlocks, 'core/video' ] };
} );
