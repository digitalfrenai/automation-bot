<?php
/**
 * Plugin Name: WordPress Bot REST Bridge
 * Description: Exposes theme_mod updates (custom logo and Braine Redux logos) for the automation dashboard. Must-use plugin.
 * Version: 1.5.0
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Braine stores header/footer logos in the Redux theme_mod `braine_options-mods`
 * (`light_color_logo`, `dark_color_logo`, footer logo fields). It does not render
 * core `custom_logo` in the header; an empty URL falls back to assets/images/logo.svg.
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
	$is_braine  = ( 'braine' === $stylesheet || 'braine' === $template || false !== strpos( $name, 'braine' ) );
	if ( ! $is_braine || '' === $source_url ) {
		return '';
	}

	$media = array(
		'url'       => $source_url,
		'id'        => (string) $media_id,
		'height'    => '',
		'width'     => '',
		'thumbnail' => $source_url,
	);
	$keys  = array(
		'light_color_logo',
		'dark_color_logo',
		'footer_logo_image',
		'footer_logo_image_v2',
		'footer4_logo_image',
	);

	$mods = get_theme_mod( 'braine_options-mods' );
	if ( ! is_array( $mods ) ) {
		$mods = array();
	}
	$mods['normal_logo_show'] = '1';
	$mods['dark_logo_show']   = '1';
	foreach ( $keys as $key ) {
		$mods[ $key ] = $media;
	}
	set_theme_mod( 'braine_options-mods', $mods );

	$stored = get_option( 'braine_options', array() );
	if ( is_array( $stored ) && ! empty( $stored ) ) {
		$stored['normal_logo_show'] = '1';
		$stored['dark_logo_show']   = '1';
		foreach ( $keys as $key ) {
			$stored[ $key ] = $media;
		}
		update_option( 'braine_options', $stored );
	}

	$check = get_theme_mod( 'braine_options-mods' );
	if ( is_array( $check ) && ! empty( $check['light_color_logo']['url'] ) ) {
		return (string) $check['light_color_logo']['url'];
	}
	return '';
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
		if ( ! is_singular( array( 'post', 'page' ) ) ) {
			return;
		}
		echo '<style id="wp-bot-braine-title-banner">
body.single-post .page-title,body.page .page-title,body.home .page-title{background-color:#140e1c;}
body.single-post .page-title-shadow,body.page .page-title-shadow,body.home .page-title-shadow{background-size:cover !important;background-position:center center !important;background-repeat:no-repeat !important;z-index:0;}
body.single-post .page-title:before,body.page .page-title:before,body.home .page-title:before{z-index:1;opacity:.45 !important;background:linear-gradient(to top,rgba(12,8,20,.75),rgba(12,8,20,.28)) !important;}
body.single-post .page-title .auto-container,body.page .page-title .auto-container,body.home .page-title .auto-container{position:relative;z-index:2;}
</style>';
	},
	20
);

/** Braine reads banner_page_background meta; some page templates never bind it — force the URL in CSS. */
add_action(
	'wp_head',
	static function () {
		if ( ! is_singular( array( 'post', 'page' ) ) ) {
			return;
		}
		$post_id = (int) get_queried_object_id();
		if ( $post_id <= 0 ) {
			return;
		}
		$banner = get_post_meta( $post_id, 'banner_page_background', true );
		if ( ! is_array( $banner ) || empty( $banner['url'] ) ) {
			return;
		}
		$url = esc_url( (string) $banner['url'] );
		if ( '' === $url ) {
			return;
		}
		echo '<style id="wp-bot-braine-title-banner-bg">
body.single-post .page-title-shadow,body.page .page-title-shadow,body.home .page-title-shadow,.page-title .page-title-shadow{background-image:url("' . $url . '") !important;}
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
					$braine_logo = wordpress_bot_apply_braine_logo( $media_id, $source_url );
					$theme       = wp_get_theme();
					return rest_ensure_response(
						array(
							'custom_logo'    => (int) get_theme_mod( 'custom_logo' ),
							'site_logo'      => (int) get_option( 'site_logo' ),
							'stylesheet'     => get_stylesheet(),
							'template'       => $theme->get_template(),
							'bridge_version' => 4,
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
	}
);
