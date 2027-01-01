/**
 * The tip under the Replace file button (PublishingTip.php). The media modal
 * draws an image's details by Ajax, so the page is watched for the tip's
 * place, and only then is the image asked about.
 */
import apiFetch from '@wordpress/api-fetch';
import { __ } from '@wordpress/i18n';

import { productUrl } from '../shared/product-url.js';

const TEXT = {
	lightroom: {
		title: __( 'Edited this image in Lightroom Classic?' ),
		text: __( 'PhotoPress for Lightroom Classic publishes the new version straight from your catalog. Every gallery that shows this image is updated too.' ),
	},
	'capture-one': {
		title: __( 'Edited this image in Capture One?' ),
		text: __( 'PhotoPress for Capture One publishes the new version straight from your session or catalog. Every gallery that shows this image is updated too.' ),
	},
};

// Live: it always has the places now on the page.
const places = document.getElementsByClassName( 'photopress-publishing-tip' );
const images = window.photopressPublishingTip?.images || '';
const answers = {};
let off = false;

function el( tag, props, ...children ) {
	const node = Object.assign( document.createElement( tag ), props );
	node.append( ...children );
	return node;
}

function show( place, plugin ) {
	const { title, text } = TEXT[ plugin ];
	const dismiss = el( 'button', { type: 'button', className: 'button-link', textContent: __( 'Don’t show this again' ) } );

	dismiss.addEventListener( 'click', () => {
		off = true;
		[ ...places ].forEach( ( other ) => other.replaceChildren() );
		apiFetch( { path: '/photopress/v1/publishing-tip', method: 'DELETE' } ).catch( () => {} );
	} );

	place.replaceChildren( el( 'span', { className: 'photopress-publishing-tip__box' },
		el( 'span', { className: `photopress-publishing-tip__icon is-${ plugin }` }, el( 'img', { src: `${ images }${ 'lightroom' === plugin ? 'glyph-white' : 'glyph-black' }.png`, alt: '' } ) ),
		el( 'span', { className: 'photopress-publishing-tip__text' },
			el( 'strong', { textContent: title } ),
			el( 'span', { textContent: text } ),
			el( 'span', { className: 'photopress-publishing-tip__links' },
				el( 'a', { href: productUrl( plugin, 'image-details', 'media' ), target: '_blank', rel: 'noopener', textContent: __( 'See how this works' ) } ),
				dismiss
			)
		)
	) );
}

function look() {
	for ( const place of [ ...places ] ) {
		if ( off || place.dataset.asked ) {
			continue;
		}

		const { id } = place.dataset;
		place.dataset.asked = '1';
		answers[ id ] = answers[ id ] || apiFetch( { path: `/photopress/v1/media/${ Number( id ) }/publishing-tip` } ).catch( () => ( {} ) );
		answers[ id ].then( ( { plugin } ) => {
			if ( ! off && TEXT[ plugin ] && place.isConnected ) {
				show( place, plugin );
			}
		} );
	}
}

look();
new MutationObserver( look ).observe( document.body, { childList: true, subtree: true } );
