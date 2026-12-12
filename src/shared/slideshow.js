/**
 * A slideshow, the one the Gallery Slideshow block shows on the page
 * (modules/gallery/GallerySlideshow.php, src/frontend/gallery-slideshow.js)
 * and the full-screen one a gallery opens (src/frontend/lightbox.js): the
 * same markup, styles (src/blocks/gallery-slideshow/style.scss) and code.
 *
 * Each half of the slideshow is a button: the left goes back, the right goes
 * forward (see src/shared/press-navigation.js for the mouse and touch
 * handling). Arrow keys work too. With data-thumbnails, a row of thumbnails
 * under the slides, the current one brought to the middle. A click on an
 * image in the source gallery (data-gallery) shows that image here, scrolls
 * to the slideshow and offers a way back.
 *
 * A slide for a video (is-video, data-video) shows its poster with a play
 * button; a press plays the video in the poster's place, and a change of
 * slide pauses it.
 *
 * Each change of slide is announced on the root as a
 * photopress-slideshow-change event, with the slide's index in its detail.
 */

import { pressNavigation } from './press-navigation';

const SLIDE = '.photopress-gallery-slideshow__slide';
const THUMBNAILS = '.photopress-gallery-slideshow__thumbnails';
const PLAY = '.photopress-gallery-slideshow__play';

/**
 * Scrolls el to the top of the window at once, even where the theme sets
 * scroll-behavior: smooth.
 */
function scrollToInstantly( el ) {
	const html = el.ownerDocument.documentElement;
	const view = el.ownerDocument.defaultView;
	const previous = html.style.scrollBehavior;

	html.style.scrollBehavior = 'auto';
	view.scrollTo( 0, el.getBoundingClientRect().top + view.pageYOffset );
	html.style.scrollBehavior = previous;
}

/**
 * The attachment id of a gallery image: core images carry wp-image-<id>;
 * PhotoPress also sets data-id.
 */
export function attachmentIdOf( img ) {
	const match = /\bwp-image-(\d+)\b/.exec( img.className || '' );

	return match ? Number( match[ 1 ] ) : Number( img.dataset.id ) || 0;
}

/**
 * Sets up one slideshow.
 *
 * @param {HTMLElement} root The block's root element.
 * @return {{show: Function, next: Function, prev: Function, current: Function, destroy: Function}} Its controls.
 */
export function createSlideshow( root ) {
	const doc = root.ownerDocument;
	const view = doc.defaultView;
	const slides = Array.from( root.querySelectorAll( SLIDE ) );
	const count = slides.length;
	const status = root.querySelector( '.photopress-gallery-slideshow__status' );
	const returnButton = root.querySelector( '.photopress-gallery-slideshow__return' );
	const reducedMotion = view.matchMedia && view.matchMedia( '(prefers-reduced-motion: reduce)' ).matches;
	// Each slide's data-src is a copy the page has already loaded, shown at
	// once at the slide's size while the file its srcset picks arrives.
	const preview = root.dataset.preview === '1';
	const cleanup = [];
	let index = Math.max( 0, slides.findIndex( ( s ) => s.classList.contains( 'is-current' ) ) );
	let returnTarget = null;

	const on = ( target, type, handler, options ) => {
		target.addEventListener( type, handler, options );
		cleanup.push( () => target.removeEventListener( type, handler, options ) );
	};

	// The width an image is shown at, worked out from its slide rather than
	// read from the image: an image's own width follows its sizes (its CSS
	// width is auto), so reading it would only give back the sizes it has,
	// or, before it loads, the placeholder's. As in the CSS: the slide's
	// width, less a caption beside the image; the height a slide allows,
	// less a caption below it, times the image's shape; and no wider than
	// the width WordPress gives it (its width attribute), as with
	// WordPress's own sizes.
	const shownWidth = ( img ) => {
		const slide = img.closest( SLIDE );
		const ratio = Number( img.getAttribute( 'width' ) ) / Number( img.getAttribute( 'height' ) );
		const caption = slide.querySelector( 'figcaption' );
		const px = ( value ) => parseFloat( value ) || 0;
		const slideStyle = view.getComputedStyle( slide );
		let width = slide.clientWidth;
		let height = Math.min( px( slideStyle.maxHeight ) || Infinity, px( view.getComputedStyle( img ).maxHeight ) || Infinity );

		if ( caption ) {
			const style = view.getComputedStyle( caption );
			const box = caption.getBoundingClientRect();
			if ( slideStyle.flexDirection === 'row' ) {
				width -= box.width + px( style.marginLeft ) + px( style.marginRight );
			} else {
				height -= box.height + px( style.marginTop ) + px( style.marginBottom );
			}
		}

		return ratio > 0 ? Math.min( width, height * ratio, Number( img.getAttribute( 'width' ) ) ) : 0;
	};

	// Sets an image's sizes to the width it is shown at, which the browser
	// picks its file from srcset by; changing it makes the browser pick
	// again, a larger file if the image has grown. Slides that are not
	// showing are laid out all the same (hidden, not removed), so any slide
	// can be measured before its image loads.
	const fit = ( img ) => {
		const width = Math.ceil( shownWidth( img ) );

		if ( width > 0 && Number.isFinite( width ) && img.getAttribute( 'sizes' ) !== `${ width }px` ) {
			img.setAttribute( 'sizes', `${ width }px` );
		}

		// A preview is as large as the file that replaces it.
		if ( preview && width > 0 && Number.isFinite( width ) ) {
			img.style.width = `${ width }px`;
		}
	};

	// A video is shown at the width its poster is shown at. The poster has
	// the video's size and shape when WordPress knows them
	// (GallerySlideshow::videoSlide()); otherwise the video's own size, from
	// its file, could differ from the poster's.
	const fitVideo = ( video ) => {
		const poster = video.closest( SLIDE ).querySelector( 'img' );
		const width = poster ? Math.floor( shownWidth( poster ) ) : 0;

		if ( width > 0 && Number.isFinite( width ) ) {
			video.style.width = `${ width }px`;
		}
	};

	// Gives a slide its real image; slides beyond the first are rendered
	// with a placeholder so the page does not load every image at once.
	const load = ( i ) => {
		const img = slides[ ( i + count ) % count ]?.querySelector( 'img' );

		if ( ! img || ! ( img.dataset.src || img.dataset.srcset ) ) {
			return;
		}

		fit( img );
		const { src, srcset } = img.dataset;
		delete img.dataset.src;
		delete img.dataset.srcset;

		if ( ! preview ) {
			if ( srcset ) {
				img.srcset = srcset;
			}
			if ( src ) {
				img.src = src;
			}
			return;
		}

		// The copy first; its srcset once it shows, so the browser keeps it
		// on screen while the sharper file loads.
		const sharpen = () => {
			if ( srcset ) {
				img.srcset = srcset;
			}
		};
		if ( src && img.getAttribute( 'src' ) !== src ) {
			img.addEventListener( 'load', sharpen, { once: true } );
			img.addEventListener( 'error', sharpen, { once: true } );
			img.src = src;
		} else if ( img.complete ) {
			sharpen();
		} else {
			img.addEventListener( 'load', sharpen, { once: true } );
		}
	};

	const announce = () => {
		if ( status ) {
			status.textContent = `${ index + 1 } / ${ count }`;
		}
	};

	// instant: change slides without the transition, as when wrapping
	// around or jumping from the gallery.
	function show( target, { direction = target > index ? 1 : -1, instant = false } = {} ) {
		const next = ( ( target % count ) + count ) % count;

		if ( next === index ) {
			return;
		}

		const from = slides[ index ];
		const to = slides[ next ];

		from.querySelector( 'video' )?.pause();

		if ( instant || reducedMotion ) {
			root.classList.add( 'is-instant' );
			from.classList.remove( 'is-current' );
			to.classList.add( 'is-current' );
			void root.offsetWidth; // apply the change before transitions return
			root.classList.remove( 'is-instant' );
		} else {
			// Slide effect: the incoming slide starts on the side it comes from.
			to.classList.add( 'is-entering', direction > 0 ? 'from-right' : 'from-left' );
			void to.offsetWidth; // apply the starting position before the transition
			to.classList.remove( 'is-entering', 'from-right', 'from-left' );

			from.classList.remove( 'is-current' );
			from.classList.add( 'is-leaving', direction > 0 ? 'to-left' : 'to-right' );
			to.classList.add( 'is-current' );

			// Once it is off, it goes back to its resting place without a
			// transition: animated, it slid back in behind the new slide while
			// it faded out. Not if it is the current slide again by then.
			view.setTimeout( () => {
				if ( from.classList.contains( 'is-current' ) ) {
					return;
				}
				from.classList.add( 'is-settling' );
				from.classList.remove( 'is-leaving', 'to-left', 'to-right' );
				void from.offsetWidth; // apply the resting state before transitions return
				from.classList.remove( 'is-settling' );
			}, 400 );
		}

		slides.forEach( ( slide, i ) => slide.setAttribute( 'aria-hidden', i === next ? 'false' : 'true' ) );

		index = next;
		load( index );
		load( index + 1 );
		load( index - 1 );
		announce();
		changed( 'smooth' );
	}

	// A video slide's video, made on the first press of its play button: the
	// poster's size, shape and place, the poster hidden behind it. Started
	// from the press, so it may play with sound.
	function play( slide ) {
		let video = slide.querySelector( 'video' );

		if ( ! video ) {
			const poster = slide.querySelector( 'img' );

			video = doc.createElement( 'video' );
			video.className = 'photopress-gallery-slideshow__image photopress-gallery-slideshow__video';
			video.src = slide.dataset.video;
			video.controls = true;
			video.playsInline = true;
			video.preload = 'auto';
			if ( poster ) {
				video.width = Number( poster.getAttribute( 'width' ) ) || 0;
				video.height = Number( poster.getAttribute( 'height' ) ) || 0;
				video.style.aspectRatio = poster.style.aspectRatio;
				video.poster = poster.currentSrc || poster.getAttribute( 'src' );
				video.setAttribute( 'aria-label', poster.alt );
				poster.hidden = true;
			}
			slide.querySelector( PLAY )?.remove();
			slide.prepend( video );
			fitVideo( video );
			video.focus( { preventScroll: true } );
		}

		video.play()?.catch?.( () => {} );
	}

	on( root, 'click', ( event ) => {
		const button = event.target.closest( PLAY );
		if ( button ) {
			event.preventDefault();
			event.stopPropagation();
			play( button.closest( SLIDE ) );
		}
	} );

	// Wrapping from the last image to the first, or back, is instant.
	const next = () => show( index + 1, { direction: 1, instant: index === count - 1 } );
	const prev = () => show( index - 1, { direction: -1, instant: index === 0 } );

	// The thumbnails: each slide's image at the thumbnail height, its file
	// picked from the slide's srcset for that width.
	const thumbnailHeight = parseInt( root.dataset.thumbnails, 10 ) || 0;
	const strip = thumbnailHeight ? root.querySelector( THUMBNAILS ) || root.appendChild( doc.createElement( 'div' ) ) : null;
	let thumbnails = [];

	if ( strip ) {
		strip.className = THUMBNAILS.slice( 1 );
		root.classList.add( 'has-thumbnails' );
		root.style.setProperty( '--pp-slideshow-thumbnail-height', `${ thumbnailHeight }px` );

		thumbnails = slides.map( ( slide, i ) => {
			const source = slide.querySelector( 'img' );
			const ratio = Number( source.getAttribute( 'width' ) ) / Number( source.getAttribute( 'height' ) ) || 1;
			const width = Math.round( thumbnailHeight * ratio );
			const img = doc.createElement( 'img' );
			const srcset = source.dataset.srcset || source.getAttribute( 'srcset' );

			img.alt = '';
			img.width = width;
			img.height = thumbnailHeight;
			img.setAttribute( 'loading', 'lazy' );
			img.setAttribute( 'decoding', 'async' );
			if ( srcset ) {
				img.srcset = srcset;
				img.sizes = `${ width }px`;
			}
			img.src = source.dataset.src || source.getAttribute( 'src' );

			const button = doc.createElement( 'button' );
			button.type = 'button';
			button.className = 'photopress-gallery-slideshow__thumbnail' + ( slide.classList.contains( 'is-video' ) ? ' is-video' : '' );
			button.dataset.position = String( i );
			// Named by its image, or else by its place.
			button.setAttribute( 'aria-label', source.alt || `${ i + 1 } / ${ count }` );
			button.append( img );
			return button;
		} );

		strip.replaceChildren( ...thumbnails );
		on( strip, 'click', ( event ) => {
			const button = event.target.closest( '.photopress-gallery-slideshow__thumbnail' );
			if ( button ) {
				show( Number( button.dataset.position ), { instant: true } );
			}
		} );
	}

	// The current thumbnail marked and brought to the middle of its row, and
	// the change announced.
	function changed( behavior ) {
		if ( strip ) {
			thumbnails.forEach( ( button, i ) => {
				button.classList.toggle( 'is-current', i === index );
				button.setAttribute( 'aria-current', i === index ? 'true' : 'false' );
			} );
			const button = thumbnails[ index ];
			const left = button.offsetLeft - ( strip.clientWidth - button.offsetWidth ) / 2;
			strip.scrollTo?.( { left: Math.max( 0, left ), behavior: reducedMotion ? 'instant' : behavior } );
		}
		root.dispatchEvent( new view.CustomEvent( 'photopress-slideshow-change', { detail: { index } } ) );
	}

	slides.forEach( ( slide, i ) => slide.setAttribute( 'aria-hidden', i === index ? 'false' : 'true' ) );
	load( index );
	load( index + 1 );
	load( index - 1 );
	announce();
	changed( 'instant' );

	// The images that have their file, measured again whenever the
	// slideshow changes size: the window resized, a phone turned. The first
	// is measured on the first call, which comes as soon as it is observed.
	if ( view.ResizeObserver ) {
		let frame = 0;
		const observer = new view.ResizeObserver( () => {
			view.cancelAnimationFrame( frame );
			frame = view.requestAnimationFrame( () => {
				slides.forEach( ( slide ) => {
					const img = slide.querySelector( 'img' );
					const video = slide.querySelector( 'video' );
					if ( img && ! img.dataset.src ) {
						fit( img );
					}
					if ( video ) {
						fitVideo( video );
					}
				} );
			} );
		} );
		observer.observe( root );
		cleanup.push( () => {
			view.cancelAnimationFrame( frame );
			observer.disconnect();
		} );
	}

	// Keyboard and touch use the buttons; the mouse navigates on press.
	on( root.querySelector( '.photopress-gallery-slideshow__next' ), 'click', next );
	on( root.querySelector( '.photopress-gallery-slideshow__prev' ), 'click', prev );
	// A video takes a mouse press for its controls, but a swipe across it
	// still changes slides. A drag along its seek bar is not a swipe: the
	// video seeks during it, or as it ends. Media events do not bubble, so
	// seeking is caught on the way down.
	let seeked = false;
	on( root, 'pointerdown', () => ( seeked = false ), { capture: true } );
	on( root, 'seeking', () => ( seeked = true ), { capture: true } );
	const scrubbed = ( event ) => seeked || Boolean( event.target.closest?.( 'video' )?.seeking );

	cleanup.push( pressNavigation( root, { prev, next, ignore: `a, .photopress-gallery-slideshow__return, ${ THUMBNAILS }, ${ PLAY }, video`, swipeOver: 'video', notSwipe: scrubbed } ) );

	on( root, 'keydown', ( event ) => {
		// The arrow keys of a focused video seek it.
		if ( event.target.closest?.( 'video' ) ) {
			return;
		}
		if ( event.key === 'ArrowRight' ) {
			event.preventDefault();
			next();
		} else if ( event.key === 'ArrowLeft' ) {
			event.preventDefault();
			prev();
		}
	} );

	// Autoplay pauses while a mouse pointer is over the slideshow and while
	// a keyboard user is on it; it stops while the page is hidden, and is
	// off for visitors who ask for reduced motion. A touch does not pause
	// it: no pointer leaves to resume it.
	if ( root.dataset.autoplay === '1' && ! reducedMotion ) {
		const delay = Math.max( 1, Number( root.dataset.delay ) || 3 ) * 1000;
		let timer = null;
		let hovered = false;
		let focused = false;
		let playing = false;

		const start = () => {
			if ( ! timer && ! hovered && ! focused && ! playing && ! doc.hidden ) {
				timer = view.setInterval( next, delay );
			}
		};
		const stop = () => {
			view.clearInterval( timer );
			timer = null;
		};

		on( root, 'pointerenter', ( event ) => {
			if ( event.pointerType === 'mouse' ) {
				hovered = true;
				stop();
			}
		} );
		on( root, 'pointerleave', ( event ) => {
			if ( event.pointerType === 'mouse' ) {
				hovered = false;
				start();
			}
		} );
		on( root, 'focusin', () => {
			if ( root.matches( ':focus-visible' ) || root.querySelector( ':focus-visible' ) ) {
				focused = true;
				stop();
			}
		} );
		on( root, 'focusout', () => {
			focused = false;
			start();
		} );
		on( doc, 'visibilitychange', () => ( doc.hidden ? stop() : start() ) );
		// A video holds the slideshow while it plays. Media events do not
		// bubble, so they are caught on the way down.
		on( root, 'play', () => {
			playing = true;
			stop();
		}, { capture: true } );
		[ 'pause', 'ended' ].forEach( ( type ) => on( root, type, () => {
			playing = false;
			start();
		}, { capture: true } ) );
		cleanup.push( stop );
		start();
	}

	// Clicking an image in the source gallery shows it here. Runs before
	// other click handlers (the PhotoPress lightbox, image links).
	const gallery = root.dataset.galleryNavigation === '1' && root.dataset.gallery ? doc.getElementById( root.dataset.gallery ) : null;

	if ( gallery ) {
		const slideOf = new Map( slides.map( ( slide, i ) => [ Number( slide.dataset.id ), i ] ) );
		const smooth = root.dataset.scrollBehavior === 'smooth';

		on( gallery, 'click', ( event ) => {
			// Modified clicks open the link in a new tab or window, as usual.
			if ( event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ) {
				return;
			}

			const item = event.target.closest( 'figure, li' );
			const img = item && item.querySelector( 'img' );
			const target = img ? slideOf.get( attachmentIdOf( img ) ) : undefined;

			if ( target === undefined ) {
				return;
			}

			event.preventDefault();
			event.stopPropagation();

			show( target, { instant: true } );
			returnTarget = event.target.closest( 'a' ) || item;
			if ( returnButton ) {
				returnButton.hidden = false;
			}
			if ( smooth ) {
				root.scrollIntoView( { behavior: 'smooth', block: 'start' } );
			} else {
				scrollToInstantly( root );
			}
		}, { capture: true } );

		// Stays after use, so the visitor can go back again.
		if ( returnButton ) {
			on( returnButton, 'click', ( event ) => {
				event.preventDefault();
				event.stopPropagation();
				if ( returnTarget ) {
					returnTarget.scrollIntoView( { behavior: 'smooth', block: 'start' } );
				}
			} );
		}
	}

	return {
		show,
		next,
		prev,
		current: () => index,
		destroy() {
			cleanup.forEach( ( fn ) => fn() );
		},
	};
}
