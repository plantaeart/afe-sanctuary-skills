# Patterns

Names are those of one GPUI release behind a component kit (here `kit`, `app_ui`). Adapt imports to the project's pinned crates.

## Dev dependencies

```toml
[target.'cfg(not(target_os = "android"))'.dependencies]
gpui-platform = { version = "=<pinned>", features = ["font-kit"] }

[dev-dependencies]
kit = { version = "=<pinned>", features = ["test-support"] }
gpui-platform = { version = "=<pinned>", features = ["test-support"] }
```

Integration test files start with `#![allow(clippy::unwrap_used, clippy::expect_used)]` when the lints deny them.

## Screen harness

```rust
struct Ui {
    screens: Entity<Screens<Fake>>,
    cx: VisualTestContext,
}

impl Ui {
    fn new(backend: Fake, width: f32) -> Ui {
        let mut cx = TestAppContext::single();
        cx.update(|cx| {
            kit::init(cx);
            app_ui::theme::apply(Default::default(), cx);
            cx.set_reduce_motion(true);
        });
        let mut screens = None;
        let window = cx.add_window(|window, cx| {
            let view = cx.new(|cx| Screens::new(backend, window, cx));
            screens = Some(view.clone());
            kit::Root::new(view, window, cx)
        });
        let mut cx = VisualTestContext::from_window(window.into(), &cx);
        cx.simulate_resize(size(px(width), px(4000.)));
        cx.update(|window, _| window.activate_window());
        Ui { screens: screens.unwrap(), cx }
    }

    fn shows(&mut self, id: &'static str) -> bool {
        self.cx.run_until_parked();
        self.cx.debug_bounds(id).is_some()
    }

    fn click(&mut self, id: &'static str) {
        self.cx.run_until_parked();
        let at = self.cx.debug_bounds(id).unwrap_or_else(|| panic!("no {id}"));
        self.cx.simulate_click(at.center(), Modifiers::none());
        self.cx.run_until_parked();
    }

    fn typed(&mut self, text: &str) {
        self.cx.simulate_input(text);
        self.cx.run_until_parked();
    }

    fn wait(&mut self, seconds: u64) {
        for _ in 0..seconds {
            self.cx.executor().advance_clock(Duration::from_secs(1));
            self.cx.run_until_parked();
        }
    }
}
```

In the component: `div().debug_selector(move || id.to_string())`.

## Keys: down and up

```rust
cx.update_window(window.into(), |_, window, cx| {
    let keystroke = Keystroke::parse("enter").unwrap();
    window.dispatch_keystroke(keystroke.clone(), cx);
    window.dispatch_event(PlatformInput::KeyUp(KeyUpEvent { keystroke }), cx);
    window.refresh();
})
.unwrap();
cx.run_until_parked();
```

Prove a blocked action both ways: it runs without the error (count > 0) and not with it (count == 0).

## Offscreen pictures (`examples/shots.rs`)

```rust
for (name, scenario, height) in PAGES {
    let text = gpui_platform::current_platform(true).text_system();
    let mut cx = HeadlessAppContext::with_platform(text, Arc::new(AllAssets), || {
        gpui_platform::current_headless_renderer()
    });
    cx.update(kit::init);
    cx.update(|cx| cx.set_reduce_motion(true));
    let window = cx.open_window(size(px(1080.), px(height)), |window, cx| {
        let screens = cx.new(|cx| Screens::new(Fake::new(scenario), window, cx));
        kit::Root::new(screens, window, cx)
    })?;
    // Pictures and icons load in the background.
    cx.allow_parking();
    cx.run_until_parked();
    cx.update_window(window.into(), |_, window, _| window.refresh())?;
    cx.run_until_parked();
    cx.capture_screenshot(window.into())?.save(format!("{out}/{name}.png"))?;
}
```

A fresh context per picture keeps state from leaking between them. A gallery screen showing every component in every state makes a second, cheap set; a test asserts each component kind is listed in it.

## Layer scan

```rust
for path in sources(&src) {
    if !path.starts_with(src.join("base")) {
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(!text.contains("kit::component"), "{}", path.display());
    }
}
```

## Locale completeness

```rust
let tables: BTreeMap<String, BTreeMap<String, String>> =
    rust_i18n_support::load_locales(folder, |_| false);
let english = &tables["en"];
for code in LANGUAGES {
    let table = &tables[code];
    assert!(table.keys().eq(english.keys()), "{code}");
    for (key, words) in english {
        assert_eq!(gaps(&table[key]), gaps(words), "{code} {key}");
        assert!(!table[key].trim().is_empty(), "{code} {key}");
    }
}
```

`gaps` returns the set of `%{...}` names; `rust-i18n-support` needs its `codegen` feature. For the other direction, collect string literals in the sources that look like `area.key` with a known area and assert each exists (counted words as `key.one`/`key.other`).
