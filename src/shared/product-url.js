/**
 * A publishing plugin's page on photopress.io, with the campaign parameters
 * that say which link in PhotoPress a visit came from. They are the same on
 * every website, so they do not identify the website or the user.
 *
 * @param {string} product lightroom or capture-one.
 * @param {string} place   The link's place: settings-tab, metadata-tab or image-details.
 * @param {string} medium  The part of WordPress it is in: settings or media.
 */
export const productUrl = ( product, place, medium = 'settings' ) =>
	`https://photopress.io/${ product }/?utm_source=photopress-plugin&utm_medium=${ medium }&utm_campaign=publishing-plugins&utm_content=${ place }`;
