/**
 * Gutenberg Blocks
 *
 * All blocks related JavaScript files should be imported here.
 * You can create a new block folder in this dir and include code
 * for that block here as well.
 *
 * All blocks should be included here since this is the file that
 * Webpack is compiling as the input file.
 */

import { registerBlockType, } from '@wordpress/blocks';

//import './block/block.js';

import * as gallery from './blocks/gallery/index.js';
import * as imageTaxonomies from './blocks/image-taxonomies/index.js';
import * as gallerySlideshow from './blocks/gallery-slideshow/index.js';
import * as attachmentImage from './blocks/attachment-image/index.js';
import * as searchPosts from './blocks/search-posts/index.js';
import * as searchSummary from './blocks/search-summary/index.js';
import * as imageFilters from './blocks/image-filters/index.js';
import * as imageFilter from './blocks/image-filter/index.js';
import './variations/gallery-layouts.js';
import './variations/gallery-video.js';



const registerBlock = ( block ) => {
	
	if ( ! block ) {
		
		return;
	}

	let { category } = block;

	const { name, settings } = block;

	if ( ! name.includes( 'gallery' ) ) {
		
		category = 'layout';
	}
	
	registerBlockType( name, {
		category,
		...settings,
	} );
};


export const registerPhotoPressBlocks = () => {
	[
		gallery,
		imageTaxonomies,
		gallerySlideshow,
		attachmentImage,
		searchPosts,
		searchSummary,
		imageFilters,
		imageFilter,
	].forEach( registerBlock );
};

registerPhotoPressBlocks();
