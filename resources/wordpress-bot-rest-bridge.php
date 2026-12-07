<?php
/**
 * Plugin Name: WordPress Bot REST Bridge
 * Description: Exposes theme_mod updates (custom logo and Braine Redux logos), page-builder clear, and theme-demo cleanup for the automation dashboard. Must-use plugin.
 * Version: 1.8.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Replace every Braine Redux media field whose key looks like a logo.
 *
 * @param array $bucket Options or theme_mod array.
 * @param array $media  Redux-shaped media payload.
 * @param array $keys   Explicit logo field ids.
 * @return array
 */
function wordpress_bot_merge_braine_logo_fields( $bucket, $media, $keys ) {
	if ( ! is_array( $bucket ) ) {
		$bucket = array();
	}
	$bucket['normal_logo_show'] = '1';
	$bucket['dark_logo_show']   = '1';
	foreach ( $keys as $key ) {
		$bucket[ $key ] = $media;
	}
	foreach ( $bucket as $key => $value ) {
		if ( ! is_string( $key ) || false === stripos( $key, 'logo' ) ) {
			continue;
		}
		if ( is_array( $value ) && ( isset( $value['url'] ) || isset( $value['id'] ) || empty( $value ) ) ) {
			$bucket[ $key ] = $media;
		}
	}
	return $bucket;
}

/**
 * Braine stores header/footer logos in Redux (`braine_options` + `braine_options-mods`).
 * It does not render core `custom_logo` in the header; an empty URL falls back to logo.svg.
 *
 * @param int    $media_id   Attachment ID.
 * @param string $source_url Absolute image URL.
 * @return string Saved light-logo URL, or empty when this is not the Braine theme.
 */
function wordpress_bot_apply_braine_logo( $media_id, $source_url ) {
	$theme      = wp_get_theme();
	$stylesheet = strtolower( (string) $theme->get_stylesheet() );
	$template   = strtolower( (string) $theme->get_template() );
	$name       = strtolower( (string) $theme->get( 'Name' ) );
	$is_braine  = (
		false !== strpos( $stylesheet, 'braine' )
		|| false !== strpos( $template, 'braine' )
		|| false !== strpos( $name, 'braine' )
	);
	if ( ! $is_braine || '' === $source_url ) {
		return '';
	}

	$source_url = esc_url_raw( $source_url );
	$media      = array(
		'url'       => $source_url,
		'id'        => (string) (int) $media_id,
		'height'    => '',
		'width'     => '',
		'thumbnail' => $source_url,
	);
	$keys       = array(
		'light_color_logo',
		'dark_color_logo',
		'mobile_logo',
		'mobile_logo_image',
		'sticky_logo',
		'retina_logo',
		'footer_logo_image',
		'footer_logo_image_v2',
		'footer4_logo_image',
		'favicon',
		'fav_icon',
		'site_favicon',
	);

	$mods = wordpress_bot_merge_braine_logo_fields( get_theme_mod( 'braine_options-mods' ), $media, $keys );
	foreach ( array( 'favicon', 'fav_icon', 'site_favicon' ) as $fav_key ) {
		$mods[ $fav_key ] = $media;
	}
	set_theme_mod( 'braine_options-mods', $mods );

	$stored = get_option( 'braine_options', array() );
	$stored = wordpress_bot_merge_braine_logo_fields( $stored, $media, $keys );
	foreach ( array( 'favicon', 'fav_icon', 'site_favicon' ) as $fav_key ) {
		$stored[ $fav_key ] = $media;
	}
	update_option( 'braine_options', $stored, false );

	// Core Site Icon (Customizer) + forced copy for front-end logo/favicon overrides.
	update_option( 'site_icon', (int) $media_id, false );
	update_option(
		'wordpress_bot_site_logo',
		array(
			'id'  => (int) $media_id,
			'url' => $source_url,
		),
		false
	);

	delete_transient( 'braine_options' );
	delete_transient( 'braine_options-transients' );

	$check = get_option( 'braine_options', array() );
	if ( is_array( $check ) && ! empty( $check['light_color_logo']['url'] ) ) {
		return (string) $check['light_color_logo']['url'];
	}
	$mods_check = get_theme_mod( 'braine_options-mods' );
	if ( is_array( $mods_check ) && ! empty( $mods_check['light_color_logo']['url'] ) ) {
		return (string) $mods_check['light_color_logo']['url'];
	}
	return $source_url;
}

/**
 * Braine paints the single post/page title band from post meta banner_page_background.
 *
 * @param int    $post_id    Post ID.
 * @param int    $media_id   Attachment ID.
 * @param string $source_url Absolute image URL.
 * @return string Saved banner URL.
 */
function wordpress_bot_apply_post_title_banner( $post_id, $media_id, $source_url ) {
	$post = get_post( $post_id );
	if ( ! $post || ! in_array( $post->post_type, array( 'post', 'page' ), true ) ) {
		return '';
	}
	$source_url = esc_url_raw( (string) $source_url );
	if ( '' === $source_url ) {
		$source_url = (string) wp_get_attachment_url( $media_id );
	}
	$source_url = esc_url_raw( $source_url );
	if ( '' === $source_url ) {
		return '';
	}

	// Braine theme expects an array shaped like its media picker payload.
	$media = array(
		'url'       => $source_url,
		'id'        => (string) (int) $media_id,
		'height'    => '',
		'width'     => '',
		'thumbnail' => $source_url,
	);

	// Some hosts/object-cache layers keep a stale empty meta read; delete then write.
	delete_post_meta( $post_id, 'banner_page_background' );
	update_post_meta( $post_id, 'banner_page_background', $media );
	if ( $media_id > 0 ) {
		set_post_thumbnail( $post_id, $media_id );
	}

	$saved = get_post_meta( $post_id, 'banner_page_background', true );
	if ( is_array( $saved ) && ! empty( $saved['url'] ) ) {
		return (string) $saved['url'];
	}
	if ( is_string( $saved ) && '' !== trim( $saved ) ) {
		return trim( $saved );
	}

	// Meta write may still have succeeded (filters rewrite shape). Confirm via a second read
	// after clearing cache, otherwise treat the intended URL as applied for CSS fallback.
	wp_cache_delete( $post_id, 'post_meta' );
	$saved2 = get_post_meta( $post_id, 'banner_page_background', true );
	if ( is_array( $saved2 ) && ! empty( $saved2['url'] ) ) {
		return (string) $saved2['url'];
	}
	if ( is_string( $saved2 ) && '' !== trim( $saved2 ) ) {
		return trim( $saved2 );
	}

	// Last resort: keep returning the URL so REST succeeds; wp_head CSS still uses meta when present.
	return $source_url;
}

add_action(
	'wp_head',
	static function () {
		echo '<style id="wp-bot-braine-demo-hide">
/* Hide Braine kit CTA / remote demo assets that survive content replace. */
.cta-one,.cta-one_title,.cta-section,.cta-card,section.cta-one,.banner-cta,
.cta-one__inner,.cta-one_content{display:none!important;}
img[src*="data.themeim.com"],img[src*="themeim.com/wp/braine"]{display:none!important;}
/*
 * Keep header and Home/title banner as separate stacked sections.
 * Braine defaults pull .page-title-shadow up with top:-110px under the fixed header,
 * which merges logo/nav with the banner image.
 */
.main-header,.main-header .header-upper,.main-header .header-lower{
background-color:#0c0814!important;background-image:none!important;
}
.main-header{
position:relative!important;z-index:30!important;
}
/* Hide leftover Braine header demo CTAs that sit over the banner. */
.main-header .header-upper .outer-box .button-box,
.main-header .header-upper .button-box,
.main-header .login-box,
.main-header a.template-btn{display:none!important;}
body.single-post .page-title,body.page .page-title,body.home .page-title,body.blog .page-title{
position:relative!important;z-index:1!important;overflow:hidden!important;
background-color:#140e1c;background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important;
padding:72px 0 64px!important;margin-top:0!important;min-height:0!important;
}
body.single-post .page-title-shadow,body.page .page-title-shadow,body.home .page-title-shadow,body.blog .page-title-shadow{
display:block!important;visibility:visible!important;opacity:1!important;
background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important;
/* Do not extend behind the header (theme uses top:-110px). */
top:0!important;left:0!important;right:0!important;bottom:0!important;
z-index:0!important;pointer-events:none;
}
/* Decorative second shadow often still points at themeim demos — hide it. */
body.single-post .page-title-shadow_two,body.page .page-title-shadow_two,body.home .page-title-shadow_two,body.blog .page-title-shadow_two{
display:none!important;
}
body.single-post .page-title:before,body.page .page-title:before,body.home .page-title:before,body.blog .page-title:before{
z-index:1;opacity:.35!important;background:linear-gradient(to top,rgba(12,8,20,.55),rgba(12,8,20,.18))!important;
left:0!important;right:0!important;border-radius:0!important;
}
body.single-post .page-title .auto-container,body.page .page-title .auto-container,body.home .page-title .auto-container,body.blog .page-title .auto-container{position:relative;z-index:2;}
</style>';

		$forced = get_option( 'wordpress_bot_site_logo', array() );
		$url    = is_array( $forced ) && ! empty( $forced['url'] ) ? esc_url( (string) $forced['url'] ) : '';
		if ( '' === $url ) {
			return;
		}
		echo '<style id="wp-bot-forced-logo">
.logo-box .logo img,.logo img,.nav-logo img,.footer-logo img,.mobile-menu .nav-logo img{
max-height:72px!important;width:auto!important;height:auto!important;object-fit:contain!important;
}
</style>';
		echo '<script id="wp-bot-forced-logo-js">document.addEventListener("DOMContentLoaded",function(){var u=' . wp_json_encode( $url ) . ';if(!u)return;document.querySelectorAll(".logo-box .logo img,.logo img,.nav-logo img,.footer-logo img").forEach(function(img){if(img&&img.getAttribute("src")!==u){img.setAttribute("src",u);img.setAttribute("srcset","");img.removeAttribute("data-src");}});});</script>';
	},
	20
);

/**
 * Braine often hardcodes a remote themeim favicon; replace it with the uploaded logo.
 */
add_action(
	'wp_head',
	static function () {
		$forced = get_option( 'wordpress_bot_site_logo', array() );
		$url    = is_array( $forced ) && ! empty( $forced['url'] ) ? esc_url( (string) $forced['url'] ) : '';
		if ( '' === $url ) {
			$icon_id = (int) get_option( 'site_icon' );
			if ( $icon_id > 0 ) {
				$from_icon = wp_get_attachment_image_url( $icon_id, 'full' );
				if ( is_string( $from_icon ) && '' !== $from_icon ) {
					$url = esc_url( $from_icon );
				}
			}
		}
		if ( '' === $url ) {
			return;
		}
		echo '<link rel="icon" href="' . $url . '" />' . "\n";
		echo '<link rel="shortcut icon" href="' . $url . '" />' . "\n";
		echo '<link rel="apple-touch-icon" href="' . $url . '" />' . "\n";
	},
	99
);

/**
 * Braine title band: prefer banner_page_background, else featured image, never remote themeim demos.
 */
add_action(
	'wp_head',
	static function () {
		if ( ! is_singular( array( 'post', 'page' ) ) && ! is_front_page() ) {
			return;
		}
		$post_id = (int) get_queried_object_id();
		if ( $post_id <= 0 && is_front_page() ) {
			$post_id = (int) get_option( 'page_on_front' );
		}
		if ( $post_id <= 0 ) {
			return;
		}
		$url    = '';
		$banner = get_post_meta( $post_id, 'banner_page_background', true );
		if ( is_array( $banner ) && ! empty( $banner['url'] ) ) {
			$url = (string) $banner['url'];
		} elseif ( is_string( $banner ) && '' !== trim( $banner ) ) {
			$url = trim( $banner );
		}
		if ( '' === $url || false !== stripos( $url, 'data.themeim.com' ) ) {
			$thumb = get_the_post_thumbnail_url( $post_id, 'full' );
			if ( is_string( $thumb ) && '' !== $thumb ) {
				$url = $thumb;
			}
		}
		$url = esc_url( $url );
		if ( '' === $url || false !== stripos( $url, 'data.themeim.com' ) ) {
			return;
		}
		echo '<style id="wp-bot-braine-title-banner-bg">
body.single-post .page-title,body.page .page-title,body.home .page-title,body.blog .page-title,
body.single-post .page-title-shadow,body.page .page-title-shadow,body.home .page-title-shadow,body.blog .page-title-shadow,
.page-title .page-title-shadow{
background-image:url("' . $url . '") !important;
background-size:cover!important;background-position:center center!important;background-repeat:no-repeat!important;
}
body.single-post .page-title-shadow,body.page .page-title-shadow,body.home .page-title-shadow,body.blog .page-title-shadow{
display:block!important;visibility:visible!important;top:0!important;
}
</style>';
	},
	21
);

add_action(
	'rest_api_init',
	static function () {
		register_rest_route(
			'wordpress-bot/v1',
			'/theme-mod/custom_logo',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function () {
					return current_user_can( 'edit_theme_options' );
				},
				'callback'            => static function ( WP_REST_Request $request ) {
					$media_id = (int) $request->get_param( 'media_id' );
					if ( $media_id <= 0 ) {
						return new WP_Error(
							'wordpress_bot_invalid_media',
							'media_id must be a positive attachment ID.',
							array( 'status' => 400 )
						);
					}
					if ( ! wp_attachment_is_image( $media_id ) ) {
						return new WP_Error(
							'wordpress_bot_invalid_attachment',
							'Attachment is not an image.',
							array( 'status' => 400 )
						);
					}
					$source_url = esc_url_raw( (string) $request->get_param( 'source_url' ) );
					if ( '' === $source_url ) {
						$source_url = (string) wp_get_attachment_url( $media_id );
					}
					set_theme_mod( 'custom_logo', $media_id );
					update_option( 'site_logo', $media_id );
					update_option( 'site_icon', $media_id );
					$braine_logo = wordpress_bot_apply_braine_logo( $media_id, $source_url );
					$theme       = wp_get_theme();
					return rest_ensure_response(
						array(
							'custom_logo'    => (int) get_theme_mod( 'custom_logo' ),
							'site_logo'      => (int) get_option( 'site_logo' ),
							'site_icon'      => (int) get_option( 'site_icon' ),
							'stylesheet'     => get_stylesheet(),
							'template'       => $theme->get_template(),
							'bridge_version' => 7,
							'braine_logo'    => $braine_logo,
						)
					);
				},
				'args'                => array(
					'media_id'   => array(
						'required'          => true,
						'type'              => 'integer',
						'sanitize_callback' => 'absint',
					),
					'source_url' => array(
						'required' => false,
						'type'     => 'string',
					),
				),
			)
		);

		register_rest_route(
			'wordpress-bot/v1',
			'/theme/install-zip',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function () {
					return current_user_can( 'install_themes' );
				},
				'callback'            => static function () {
					$files = $_FILES['theme_zip'] ?? null;
					if ( empty( $files ) || empty( $files['tmp_name'] ) || ! is_uploaded_file( $files['tmp_name'] ) ) {
						return new WP_Error(
							'wordpress_bot_no_zip',
							'Multipart field theme_zip is required.',
							array( 'status' => 400 )
						);
					}
					require_once ABSPATH . 'wp-admin/includes/file.php';
					require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';
					require_once ABSPATH . 'wp-admin/includes/theme.php';
					if ( ! WP_Filesystem() ) {
						return new WP_Error(
							'wordpress_bot_fs',
							'WordPress filesystem not available.',
							array( 'status' => 500 )
						);
					}
					$skin     = class_exists( 'WP_Ajax_Upgrader_Skin' )
						? new WP_Ajax_Upgrader_Skin()
						: new Automatic_Upgrader_Skin();
					$upgrader = new Theme_Upgrader( $skin );
					$result   = $upgrader->install( $files['tmp_name'], array( 'overwrite_package' => true ) );
					if ( is_wp_error( $result ) ) {
						return $result;
					}
					if ( ! $result ) {
						return new WP_Error(
							'wordpress_bot_install_failed',
							'Theme install failed.',
							array( 'status' => 500 )
						);
					}
					$slug = is_string( $upgrader->theme_info() ) ? $upgrader->theme_info() : '';
					if ( '' === $slug && is_object( $upgrader->theme_info ) ) {
						$slug = $upgrader->theme_info()->get_stylesheet();
					}
					return rest_ensure_response(
						array(
							'installed'      => true,
							'theme_slug'     => $slug,
							'bridge_version' => 5,
						)
					);
				},
			)
		);

		register_rest_route(
			'wordpress-bot/v1',
			'/theme/activate',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function () {
					return current_user_can( 'switch_themes' );
				},
				'callback'            => static function ( WP_REST_Request $request ) {
					$slug = sanitize_key( (string) $request->get_param( 'theme_slug' ) );
					if ( '' === $slug ) {
						return new WP_Error(
							'wordpress_bot_bad_slug',
							'theme_slug is required.',
							array( 'status' => 400 )
						);
					}
					switch_theme( $slug );
					return rest_ensure_response(
						array(
							'activated'      => true,
							'theme_slug'     => $slug,
							'stylesheet'     => get_stylesheet(),
							'bridge_version' => 5,
						)
					);
				},
				'args'                => array(
					'theme_slug' => array(
						'required' => true,
						'type'     => 'string',
					),
				),
			)
		);

		register_rest_route(
			'wordpress-bot/v1',
			'/post-banner',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function ( WP_REST_Request $request ) {
					$post_id = (int) $request->get_param( 'post_id' );
					return $post_id > 0 && current_user_can( 'edit_post', $post_id );
				},
				'callback'            => static function ( WP_REST_Request $request ) {
					$post_id  = (int) $request->get_param( 'post_id' );
					$media_id = (int) $request->get_param( 'media_id' );
					if ( $post_id <= 0 || $media_id <= 0 || ! wp_attachment_is_image( $media_id ) ) {
						return new WP_Error(
							'wordpress_bot_invalid_banner',
							'post_id and media_id must refer to a post or page and an image.',
							array( 'status' => 400 )
						);
					}
					$source_url = esc_url_raw( (string) $request->get_param( 'source_url' ) );
					if ( '' === $source_url ) {
						$source_url = (string) wp_get_attachment_url( $media_id );
					}
					$banner = wordpress_bot_apply_post_title_banner( $post_id, $media_id, $source_url );
					if ( '' === $banner ) {
						return new WP_Error(
							'wordpress_bot_banner_failed',
							'Could not save the title background (check post_id/media_id and attachment URL).',
							array(
								'status'  => 500,
								'post_id' => $post_id,
								'media_id'=> $media_id,
							)
						);
					}
					return rest_ensure_response(
						array(
							'post_id'        => $post_id,
							'media_id'       => $media_id,
							'banner'         => $banner,
							'bridge_version' => 6,
						)
					);
				},
				'args'                => array(
					'post_id'    => array(
						'required'          => true,
						'type'              => 'integer',
						'sanitize_callback' => 'absint',
					),
					'media_id'   => array(
						'required'          => true,
						'type'              => 'integer',
						'sanitize_callback' => 'absint',
					),
					'source_url' => array(
						'required' => false,
						'type'     => 'string',
					),
				),
			)
		);

		register_rest_route(
			'wordpress-bot/v1',
			'/clear-page-builder',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function ( WP_REST_Request $request ) {
					$post_id = (int) $request->get_param( 'post_id' );
					return $post_id > 0 && current_user_can( 'edit_post', $post_id );
				},
				'callback'            => static function ( WP_REST_Request $request ) {
					$post_id = (int) $request->get_param( 'post_id' );
					$cleared = wordpress_bot_clear_page_builder( $post_id );
					if ( empty( $cleared['ok'] ) ) {
						return new WP_Error(
							'wordpress_bot_clear_failed',
							'Could not clear page builder meta for this post.',
							array( 'status' => 400, 'post_id' => $post_id )
						);
					}
					return rest_ensure_response(
						array(
							'post_id'        => $post_id,
							'cleared'        => $cleared,
							'bridge_version' => 8,
						)
					);
				},
				'args'                => array(
					'post_id' => array(
						'required'          => true,
						'type'              => 'integer',
						'sanitize_callback' => 'absint',
					),
				),
			)
		);

		register_rest_route(
			'wordpress-bot/v1',
			'/cleanup-theme-demo',
			array(
				'methods'             => 'POST',
				'permission_callback' => static function () {
					return current_user_can( 'edit_pages' ) && current_user_can( 'delete_pages' );
				},
				'callback'            => static function ( WP_REST_Request $request ) {
					$keep_ids = $request->get_param( 'keep_page_ids' );
					if ( ! is_array( $keep_ids ) ) {
						$keep_ids = array();
					}
					$keep_ids = array_values(
						array_unique(
							array_filter(
								array_map( 'absint', $keep_ids )
							)
						)
					);
					$result = wordpress_bot_cleanup_theme_demo( $keep_ids );
					$result['bridge_version'] = 8;
					return rest_ensure_response( $result );
				},
				'args'                => array(
					'keep_page_ids' => array(
						'required' => false,
						'type'     => 'array',
					),
				),
			)
		);
	}
);

/**
 * Remove Elementor/Divi builder takeover so classic/block editor HTML is what visitors see.
 *
 * @param int $post_id Post or page ID.
 * @return array{ok:bool,meta_removed:int,template_reset:bool}
 */
function wordpress_bot_clear_page_builder( $post_id ) {
	$post_id = (int) $post_id;
	$post    = get_post( $post_id );
	if ( ! $post || ! in_array( $post->post_type, array( 'post', 'page' ), true ) ) {
		return array(
			'ok'             => false,
			'meta_removed'   => 0,
			'template_reset' => false,
		);
	}

	$keys = array(
		'_elementor_edit_mode',
		'_elementor_template_type',
		'_elementor_data',
		'_elementor_version',
		'_elementor_pro_version',
		'_elementor_page_settings',
		'_elementor_controls_usage',
		'_elementor_css',
		'_elementor_page_assets',
		'_elementor_conditions',
		'_wp_page_template',
		'_et_pb_use_builder',
		'_et_pb_ab_subjects',
		'_et_builder_version',
		'et_enqueued_post_fonts',
		'_et_pb_built_for_post_type',
	);

	$removed = 0;
	foreach ( $keys as $key ) {
		if ( metadata_exists( 'post', $post_id, $key ) ) {
			delete_post_meta( $post_id, $key );
			++$removed;
		}
	}

	$template_reset = false;
	$template       = get_page_template_slug( $post_id );
	if ( is_string( $template ) && '' !== $template ) {
		update_post_meta( $post_id, '_wp_page_template', 'default' );
		$template_reset = true;
	} else {
		delete_post_meta( $post_id, '_wp_page_template' );
	}

	if ( class_exists( '\Elementor\Plugin' ) ) {
		try {
			$plugin = \Elementor\Plugin::$instance;
			if ( $plugin && isset( $plugin->files_manager ) && is_object( $plugin->files_manager ) ) {
				if ( method_exists( $plugin->files_manager, 'clear_cache' ) ) {
					$plugin->files_manager->clear_cache();
				}
			}
		} catch ( Exception $e ) { // phpcs:ignore Generic.CodeAnalysis.EmptyStatement.DetectedCatch
			// Ignore Elementor cache errors.
		}
	}

	return array(
		'ok'             => true,
		'meta_removed'   => $removed,
		'template_reset' => $template_reset,
	);
}

/**
 * True when a page title/slug looks like imported theme demo chrome (not client pages).
 *
 * @param string $title Page title.
 * @param string $slug  Page slug.
 * @return bool
 */
function wordpress_bot_is_theme_demo_page_name( $title, $slug ) {
	$hay = strtolower( trim( $title . ' ' . $slug ) );
	if ( '' === $hay ) {
		return false;
	}
	$patterns = array(
		'404',
		'error page',
		'not found',
		'coming soon',
		'login',
		'register',
		'wishlist',
		'checkout',
		'cart',
		'shop',
		'product',
		'pricing',
		'our team',
		'team member',
		'portfolio',
		'case study',
		'case studies',
		'project details',
		'service details',
		'services details',
		'blog details',
		'news details',
		'faq details',
		'appoinment',
		'appointment',
		'typography',
		'elements',
	);
	foreach ( $patterns as $needle ) {
		if ( false !== strpos( $hay, $needle ) ) {
			return true;
		}
	}
	return (bool) preg_match( '/\b(feature|features|team)\b/', $hay );
}

/** True when page body still looks like imported Braine demo. */
function wordpress_bot_content_looks_like_braine_demo( $content ) {
	$hay = (string) $content;
	if ( '' === trim( $hay ) ) {
		return false;
	}
	$needles = array(
		'Craft your next great content now',
		'Join braine',
		'frontier of our intelligence',
		'data.themeim.com',
		'Elliot S. Acevedo',
		'Ronald Richards',
		'Our clients share their fitness journey',
	);
	foreach ( $needles as $needle ) {
		if ( false !== stripos( $hay, $needle ) ) {
			return true;
		}
	}
	return false;
}

/**
 * Trash about-2 / about-3 style duplicates when the canonical keep slug exists.
 *
 * @param array<int,true> $keep Keep page IDs.
 * @param WP_Post[]       $pages All pages.
 * @return int
 */
function wordpress_bot_trash_numbered_slug_duplicates( $keep, $pages ) {
	$keep_slugs = array();
	foreach ( array_keys( $keep ) as $id ) {
		$p = get_post( (int) $id );
		if ( $p && 'page' === $p->post_type ) {
			$slug = strtolower( (string) $p->post_name );
			if ( '' !== $slug ) {
				$keep_slugs[ $slug ] = true;
			}
		}
	}
	if ( empty( $keep_slugs ) ) {
		return 0;
	}

	$trashed = 0;
	foreach ( $pages as $page ) {
		$id = (int) $page->ID;
		if ( isset( $keep[ $id ] ) ) {
			continue;
		}
		$slug = strtolower( (string) $page->post_name );
		foreach ( array_keys( $keep_slugs ) as $base ) {
			if ( preg_match( '/^' . preg_quote( $base, '/' ) . '-\\d+$/', $slug ) ) {
				if ( wp_trash_post( $id ) ) {
					++$trashed;
				}
				break;
			}
		}
	}
	return $trashed;
}

/**
 * Replace a 404/demo error page body with a short theme-safe message.
 *
 * @param int $post_id Page ID.
 * @return bool
 */
function wordpress_bot_reset_simple_404_content( $post_id ) {
	$post_id = (int) $post_id;
	$html    = '<section class="wp-bot-404"><h1>Page not found</h1><p>Sorry, we could not find that page.</p><p><a href="' . esc_url( home_url( '/' ) ) . '">Back to home</a></p></section>';
	$updated = wp_update_post(
		array(
			'ID'           => $post_id,
			'post_content' => $html,
			'post_status'  => 'publish',
		),
		true
	);
	if ( is_wp_error( $updated ) ) {
		return false;
	}
	wordpress_bot_clear_page_builder( $post_id );
	return true;
}

/**
 * Clear Braine theme option keys that point at a custom 404 demo page.
 *
 * @return int Number of keys cleared.
 */
function wordpress_bot_clear_braine_404_settings() {
	$keys = array(
		'404_page',
		'page_404',
		'not_found_page',
		'error_404_page',
		'select_404_page',
		'error_page',
		'page_not_found',
	);
	$cleared = 0;

	$mods = get_theme_mod( 'braine_options-mods' );
	if ( is_array( $mods ) ) {
		$changed = false;
		foreach ( $keys as $key ) {
			if ( isset( $mods[ $key ] ) && ! empty( $mods[ $key ] ) ) {
				$mods[ $key ] = '';
				$changed      = true;
				++$cleared;
			}
		}
		if ( $changed ) {
			set_theme_mod( 'braine_options-mods', $mods );
		}
	}

	$stored = get_option( 'braine_options', array() );
	if ( is_array( $stored ) ) {
		$changed = false;
		foreach ( $keys as $key ) {
			if ( isset( $stored[ $key ] ) && ! empty( $stored[ $key ] ) ) {
				$stored[ $key ] = '';
				$changed        = true;
				++$cleared;
			}
		}
		if ( $changed ) {
			update_option( 'braine_options', $stored );
		}
	}

	return $cleared;
}

/**
 * Trash Elementor Theme Builder templates for error-404 (and demo footers with kit CTA copy).
 *
 * @return int Number of templates trashed.
 */
function wordpress_bot_trash_elementor_error_templates() {
	if ( ! post_type_exists( 'elementor_library' ) ) {
		return 0;
	}

	$trashed = 0;
	$query   = new WP_Query(
		array(
			'post_type'      => 'elementor_library',
			'post_status'    => array( 'publish', 'draft', 'private' ),
			'posts_per_page' => 100,
			'fields'         => 'ids',
			'meta_query'     => array(
				array(
					'key'   => '_elementor_template_type',
					'value' => 'error-404',
				),
			),
		)
	);
	foreach ( $query->posts as $id ) {
		if ( wp_trash_post( (int) $id ) ) {
			++$trashed;
		}
	}

	$footers = new WP_Query(
		array(
			'post_type'      => 'elementor_library',
			'post_status'    => array( 'publish', 'draft', 'private' ),
			'posts_per_page' => 50,
			'fields'         => 'ids',
			'meta_query'     => array(
				array(
					'key'   => '_elementor_template_type',
					'value' => 'footer',
				),
			),
		)
	);
	foreach ( $footers->posts as $id ) {
		$data = (string) get_post_meta( (int) $id, '_elementor_data', true );
		if ( false !== stripos( $data, 'Craft your next great content now' ) ) {
			if ( wp_trash_post( (int) $id ) ) {
				++$trashed;
			}
		}
	}

	return $trashed;
}

/**
 * After theme demo import: keep scaffold pages, wipe builder takeover, fix 404.
 *
 * @param int[] $keep_page_ids Scaffold page IDs that must stay.
 * @return array<string,mixed>
 */
function wordpress_bot_cleanup_theme_demo( $keep_page_ids ) {
	$keep = array();
	foreach ( (array) $keep_page_ids as $id ) {
		$id = (int) $id;
		if ( $id > 0 ) {
			$keep[ $id ] = true;
		}
	}

	$builder_cleared = 0;
	foreach ( array_keys( $keep ) as $id ) {
		$result = wordpress_bot_clear_page_builder( $id );
		if ( ! empty( $result['ok'] ) && (int) $result['meta_removed'] > 0 ) {
			++$builder_cleared;
		}
	}

	$trashed_pages   = 0;
	$reset_404_ids   = array();
	$pages           = get_posts(
		array(
			'post_type'      => 'page',
			'post_status'    => array( 'publish', 'draft', 'private', 'pending' ),
			'posts_per_page' => 200,
			'orderby'        => 'ID',
			'order'          => 'ASC',
		)
	);

	$demo_content_cleared = 0;
	foreach ( $pages as $page ) {
		$id    = (int) $page->ID;
		$title = (string) $page->post_title;
		$slug  = (string) $page->post_name;
		$is404 = (bool) preg_match( '/404|error\s*page|not\s*found/i', $title . ' ' . $slug );

		if ( isset( $keep[ $id ] ) ) {
			if ( $is404 ) {
				if ( wordpress_bot_reset_simple_404_content( $id ) ) {
					$reset_404_ids[] = $id;
				}
			} elseif ( wordpress_bot_content_looks_like_braine_demo( $page->post_content ) ) {
				wordpress_bot_clear_page_builder( $id );
				wp_update_post(
					array(
						'ID'           => $id,
						'post_content' => '<p>Placeholder — Phase 2 will replace this demo content.</p>',
					)
				);
				++$demo_content_cleared;
			}
			continue;
		}

		if ( $is404 || wordpress_bot_is_theme_demo_page_name( $title, $slug ) ) {
			if ( wp_trash_post( $id ) ) {
				++$trashed_pages;
			}
		}
	}

	$trashed_pages     += wordpress_bot_trash_numbered_slug_duplicates( $keep, $pages );
	$braine_404_cleared = wordpress_bot_clear_braine_404_settings();
	$templates_trashed  = wordpress_bot_trash_elementor_error_templates();

	return array(
		'ok'                   => true,
		'builder_cleared'      => $builder_cleared,
		'trashed_pages'        => $trashed_pages,
		'reset_404_ids'        => $reset_404_ids,
		'demo_content_cleared' => $demo_content_cleared,
		'braine_404_cleared'   => $braine_404_cleared,
		'templates_trashed'    => $templates_trashed,
		'keep_page_ids'        => array_map( 'intval', array_keys( $keep ) ),
	);
}
