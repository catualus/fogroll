//! Windows' "Text size" (Settings > Accessibility). WebView2 draws every page bigger by it, which
//! Tauri doesn't know: a window made for a page of a set size has to grow by it too, or it cuts
//! the page off. Fogroll Setup (apps/setup) uses this file as well.

/// How much bigger pages are drawn: 1.0, as most people have it, up to 2.25.
pub fn get() -> f64 {
    #[cfg(windows)]
    {
        use windows::UI::ViewManagement::UISettings;
        UISettings::new().and_then(|settings| settings.TextScaleFactor()).unwrap_or(1.0)
    }
    #[cfg(not(windows))]
    1.0
}
