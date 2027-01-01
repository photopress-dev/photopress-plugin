/**
 * The Lightroom & Capture One settings tab: the separate plugins that publish
 * images from each, and how to connect one to this website. It has no
 * settings. Its images are in the plugin, so the tab loads nothing from
 * another server.
 */
import { Fragment } from '@wordpress/element';
import { Button } from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';

import FeatureSection from '../shared/feature-section.js';

/**
 * A plugin's page on photopress.io, with the campaign parameters that say
 * which link in the settings a visit came from. They are the same on every
 * website, so they do not identify the website or the user.
 *
 * @param {string} product lightroom or capture-one.
 * @param {string} place   The link's place: settings-tab or metadata-tab.
 */
export const productUrl = ( product, place ) =>
	`https://photopress.io/${ product }/?utm_source=photopress-plugin&utm_medium=settings&utm_campaign=publishing-plugins&utm_content=${ place }`;

const IMAGES = ( window.photopress_options_conf?.plugin_url || '' ) + '/static/images/';

const PRODUCTS = [
	{
		id: 'lightroom',
		name: __( 'PhotoPress for Lightroom Classic' ),
		intro: __( 'Publish images from Lightroom Classic straight to your website.' ),
		exports: __( 'Lightroom exports with your settings and uploads for you.' ),
		requires: __( 'Requires Lightroom Classic' ),
		image: 'lightroom-export.jpg',
		alt: __( 'Lightroom’s Export dialog with PhotoPress chosen' ),
		glyph: 'glyph-white.png',
	},
	{
		id: 'capture-one',
		name: __( 'PhotoPress for Capture One' ),
		intro: __( 'Publish images from Capture One straight to your website.' ),
		exports: __( 'Capture One exports with your settings and uploads for you.' ),
		requires: __( 'Requires Capture One 16 on macOS 12 or later' ),
		image: 'capture-one-publish.jpg',
		alt: __( 'Capture One’s Publish menu with PhotoPress chosen' ),
		glyph: 'glyph-black.png',
	},
];

const Product = ( { product } ) => (
	<section className="photopress-product" data-product={ product.id } aria-labelledby={ `photopress-product-${ product.id }` }>
		<img className="photopress-product__image" src={ IMAGES + product.image } alt={ product.alt } />
		<div className="photopress-product__body">
			<div className="photopress-product__name">
				<span className={ `photopress-product__icon is-${ product.id }` }><img src={ IMAGES + product.glyph } alt="" /></span>
				<h2 id={ `photopress-product-${ product.id }` }>{ product.name }</h2>
			</div>
			<p>{ product.intro }</p>
			<ul>
				<li>{ product.exports }</li>
				<li>{ __( 'When you edit an image again, the new version replaces the old one on every page where the image appears.' ) }</li>
				<li>{ __( 'Add images to a page’s gallery in the order you choose.' ) }</li>
			</ul>
			<div className="photopress-product__buy">
				<p>
					<strong>{ __( '14-day free trial' ) }</strong><br />
					{ product.requires }
				</p>
				<Button variant="primary" href={ productUrl( product.id, 'settings-tab' ) } target="_blank" rel="noopener" aria-label={ sprintf( __( 'Learn more about %s (opens in a new tab)' ), product.name ) }>{ __( 'Learn more' ) }</Button>
			</div>
		</div>
	</section>
);

export default function PublishingPlugins() {
	return (
		<Fragment>
			<div className="photopress-products__intro">
				<h1>{ __( 'Publish from Lightroom or Capture One' ) }</h1>
				<p>{ __( 'PhotoPress works with separate publishing plugins for the software you edit in. They send finished images to this website and keep them up to date.' ) }</p>
			</div>

			<div className="photopress-products">
				{ PRODUCTS.map( ( product ) => <Product key={ product.id } product={ product } /> ) }
			</div>

			<FeatureSection
				className="photopress-products__setup"
				title={ __( 'Already have one? Connect this website' ) }
				description={ __( 'The plugin signs in with an application password, which is separate from your usual one.' ) }
			>
				<ol>
					<li>{ __( 'Create an application password in your WordPress profile.' ) }</li>
					<li>{ __( 'In the plugin’s settings, enter this website’s address, your username and the new password.' ) }</li>
					<li>{ __( 'Press Test Connection. The plugin says exactly what to fix if anything is wrong.' ) }</li>
				</ol>
				<div className="photopress-products__links">
					<Button variant="secondary" href="profile.php#application-passwords-section">{ __( 'Create an application password' ) }</Button>
					<Button variant="link" target="_blank" href="https://github.com/photopress-dev/photopress-lightroom-releases/wiki/Setting-up-a-website">{ __( 'Lightroom setup guide' ) }</Button>
					<Button variant="link" target="_blank" href="https://github.com/photopress-dev/photopress-capture-one-releases/wiki/Setting-up-a-website">{ __( 'Capture One setup guide' ) }</Button>
				</div>
			</FeatureSection>
		</Fragment>
	);
}
