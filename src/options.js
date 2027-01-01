/* eslint-disable camelcase */
/**
 * WordPress dependencies
 */
const { __ } = wp.i18n;

const {
	BaseControl,
	Button,
	ExternalLink,
	PanelBody,
	PanelRow,
	Placeholder,
	Spinner,
	ToggleControl,
} = wp.components;

import { TabPanel } from '@wordpress/components';
import apiFetch from '@wordpress/api-fetch';

const {
	createRoot,
	Component,
	Fragment
} = wp.element;

/**
 * Internal dependencies
 */
import MetadataSettings from './options/metadata.js';
import SlideshowSettings from './options/slideshow.js';
import MediaSettings from './options/media.js';
import ImagesSettings from './options/images.js';
import GallerySettings from './options/gallery.js';
import SearchSettings from './options/search.js';
import SeoSettings from './options/seo.js';
import PublishingPlugins from './options/publishing.js';

class SettingsPage extends Component {
	
	constructor() {
		
		super( ...arguments );
		
		this.settingsModules = {};
		
		// these are the modules that are active. set as a prop on the container
		let modules = JSON.parse( this.props.modules );
		
		// loop through leys to build the settings module control obj
		let modules_keys = Object.keys( modules );
		for (var i = 0; i < modules_keys.length; i++) {
			
			// this is the name format that settings are stored in WP options table
			let name = 'photopress_core_' + modules_keys[ i ];
			
			let label = modules[ modules_keys[ i ] ].label;
			
			// if a module has set a label then it is new style and can have its settings page rendered
			if ( label ) {
				this.settingsModules[ name ] = {label: label };
			}
		}; 

		this.state = {
			isAPILoaded: false,
			isAPISaving: false,
			// The tab, and a page within it: photopress_core_metadata/taxonomy/parent/new.
			hash: window.location.hash.substring( 1 ),
		};

		this.onHashChange = () => this.setState( { hash: window.location.hash.substring( 1 ) } );
		
		//console.log(this.props);
	}

	componentDidMount() {
		
		window.addEventListener( 'hashchange', this.onHashChange );
			
		// load site settings
		apiFetch( { path: '/wp/v2/settings' } ).then( response => {
			
			this.setState({
				photopress_core_metadata: response.photopress_core_metadata ,
				photopress_core_slideshow: response.photopress_core_slideshow ,
				photopress_core_media: response.photopress_core_media ,
				photopress_core_images: response.photopress_core_images ,
				photopress_core_gallery: response.photopress_core_gallery ,
				photopress_core_search: response.photopress_core_search ,
				photopress_core_seo: response.photopress_core_seo ,
				photopress_core_base: response.photopress_core_base,
				isAPILoaded: true
			});
		});
	}
	
	componentWillUnmount() {
		
		window.removeEventListener( 'hashchange', this.onHashChange );
	}
	
	getSettingsModuleNames() {
		
		return Object.keys(this.settingsModules);
	}
	
	generateNavTabs() {
		
		let modules = this.getSettingsModuleNames();
		let tabs = [];
		modules.map( (val, idx) => {
			
			tabs.push(
				{
	                name: val,
	                title: this.settingsModules[val].label,
	                className: 'tab-one',
	            }	
			);
			
		});	
		
		// Not a module: it has no settings.
		tabs.push( { name: 'photopress_core_publishing', title: __( 'Lightroom & Capture One' ), className: 'tab-one' } );
		
		return tabs;
	}
	
	packageModuleKey( name ) {
		
		return 'photopress_core_' + name;
	}
	
	render() {
		
		if ( ! this.state.isAPILoaded ) {
			return (
				<Placeholder>
					<Spinner/>
				</Placeholder>
			);
		}
		
		const { 
			thumbnailHeight, 
			enable 
			
		} = this.state.photopress_core_slideshow;
		
		const {
			custom_taxonomies,
			default_taxonomies
			
		} = this.state.photopress_core_metadata;
		
		
		const renderMetaDataSettings = () => (
			
			<MetadataSettings
				key = {"metadataoptionspage'"}
				data= {this.state.photopress_core_metadata}
				settingsGroup={"photopress_core_metadata"}
				route={ this.state.hash.split( '/' ).slice( 1 ).join( '/' ) }
				archivePages={ false !== ( this.state.photopress_core_search || {} ).taxonomy_pages }
			/>	
		);
		
		const renderSlideshowSettings = () => (
			
			<SlideshowSettings
				key = {"slideshowoptionspage'"}
				data= {this.state.photopress_core_slideshow}
				settingsGroup={"photopress_core_slideshow"}
			/>	
		);
		
		const renderMediaSettings = () => (
			
			<MediaSettings
				key = {"mediaoptionspage"}
				data= {this.state.photopress_core_media}
				settingsGroup={"photopress_core_media"}
			/>	
		);
		
		const renderImagesSettings = () => (
			
			<ImagesSettings
				key = {"imagesoptionspage"}
				data= {this.state.photopress_core_images}
				settingsGroup={"photopress_core_images"}
			/>	
		);
		
		const renderGallerySettings = () => (
			
			<GallerySettings
				key = {"galleryoptionspage"}
				data= {this.state.photopress_core_gallery}
				settingsGroup={"photopress_core_gallery"}
			/>	
		);
		
		const renderSearchSettings = () => (
			
			<SearchSettings
				key = {"searchoptionspage"}
				data= {this.state.photopress_core_search}
				settingsGroup={"photopress_core_search"}
				onChange={ ( settings ) => this.setState( { photopress_core_search: settings } ) }
			/>	
		);
		
		const renderSeoSettings = () => (
			
			<SeoSettings
				key = {"seooptionspage"}
				data= {this.state.photopress_core_seo}
				settingsGroup={"photopress_core_seo"}
			/>	
		);
		
		const renderTab = (tab) => { 
			//console.log(tab);
			let rf = function() {};
			let anchor = this.state.hash.split( '/' )[ 0 ] || tab.name;
			
			switch( anchor ) {
				
				case "photopress_core_metadata":
				
					rf = renderMetaDataSettings;
					
					break;
					
				case "photopress_core_slideshow":
					
					rf = renderSlideshowSettings;
				
					break;	
					
				case "photopress_core_media":
					
					rf = renderMediaSettings;
				
					break;	
					
				case "photopress_core_images":
					
					rf = renderImagesSettings;
				
					break;	
					
				case "photopress_core_gallery":
					
					rf = renderGallerySettings;
				
					break;	
					
				case "photopress_core_search":
					
					rf = renderSearchSettings;
				
					break;	
					
				case "photopress_core_seo":
					
					rf = renderSeoSettings;
				
					break;	
					
				case "photopress_core_publishing":
					
					rf = () => <PublishingPlugins />;
				
					break;	
			}
			
			
			
			return ( 
				
				rf()
		
		)};
		
		const logo_url = photopress_options_conf.plugin_url + '/static/images/logo-200w.png';
		
		return (
			<Fragment>
					
				<div className="photopress-options-container">
					
					<div className="masthead row">
						<div className="masthead-container">
							<div className="logo">
								<h1>
									<img src={logo_url} alt={__( 'PhotoPress' ) } />
								</h1>
							</div>
						</div>
					</div>
					
					
					<div className="settings row">
					
						<TabPanel className="tab-navigation row"
					        activeClass="active-tab"
					        initialTabName={ this.state.hash.split( '/' )[ 0 ] || null } 
					        onSelect={ ( tabName ) => {
					        	// Not when it is the tab already shown, as on load: that
					        	// would drop the page within it.
					        	if ( tabName !== this.state.hash.split( '/' )[ 0 ] ) {
					        		window.location.hash = tabName;
					        	}
					        } }
					        tabs={ this.generateNavTabs() }
					    >
					        {
					            ( tab ) => renderTab(tab)
					        }
					        
					    </TabPanel>
						
						
							
						<PanelBody>
							<div className="photopress-options-info">
								<h2>{ __( 'Got a question? Found a bug?' ) }</h2>
	
								<p>{ __( 'Visit us on Github if you need any help.' ) }</p>
	
								<div className="photopress-info-button-group">
									<Button
										isSecondary
										className="right-pad"
										target="_blank"
										href="https://github.com/photopress-dev/photopress-plugin/issues"
									>
										{ __( 'Submit a question / bug' ) }
									</Button>
	
									<Button
										isSecondary
										target="_blank"
										href="https://github.com/photopress-dev/photopress-plugin/wiki"
									>
										{ __( 'Documentation' ) }
									</Button>
								</div>
							</div>
						</PanelBody>
					</div>
				</div>
			</Fragment>
		);
	}
}

if ( document.getElementById( 'photopress-core-options' ) ) {
	
	// createRoot: ReactDOM.render is deprecated in React 18 and removed in 19.
	createRoot( document.getElementById( 'photopress-core-options' ) ).render(
			<SettingsPage
				modules={ document.querySelector('#photopress-core-options').dataset.modules }
			/>
	);
}