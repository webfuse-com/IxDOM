(() => {
	const DEFAULT_HTML_INPUT = `
<h1>Our Pizza</h1>
<div style="display: flex; flex-wrap: wrap; gap: 1rem;">
  <article style="position: relative;">
    <h2>Margherita</h2>
    <p>Mozzarella, tomatoes and basil.</p>
    <button type="button">Add</button>
  </article>
  <article style="position: relative;">
    <h2>Capricciosa</h2>
    <p>Sold out.</p>
    <button type="button" disabled>Add</button>
  </article>
  <article style="position: relative;">
    <h2>Diavola</h2>
    <p>Coming soon.</p>
    <button type="button">Add</button>
    <div style="position: absolute; inset: 0; background-color: #FFFFFFCC;"></div>
  </article>
</div>
		`.trim();
	const CHECK_PRESETS = {
		hidden: `
<button type="button" hidden>Hidden</button>
		`,
		inert: `
<div inert>
  <button type="button">Inert</button>
</div>
		`,
		disabled: `
<fieldset disabled>
  <button type="button">Disabled</button>
</fieldset>
		`,
		ariaHidden: `
<div aria-hidden="true">
  <button type="button">ARIA hidden</button>
</div>
		`,
		ariaDisabled: `
<button type="button" aria-disabled="true">ARIA disabled</button>
		`,
		transparent: `
<button type="button" style="opacity: 0;">Transparent</button>
		`,
		invisible: `
<button type="button" style="visibility: hidden;">Invisible</button>
		`,
		unclickable: `
<button type="button" style="pointer-events: none;">Unclickable</button>
		`,
		unrendered: `
<details>
  <summary>Details</summary>
  <button type="button">Unrendered</button>
</details>
		`,
		collapsed: `
<button type="button" style="width: 0; height: 0; padding: 0; border: 0; overflow: hidden;">Collapsed</button>
		`,
		clipped: `
<button type="button" style="position: absolute; left: -1000px;">Clipped</button>
		`,
		offScrolled: `
<div style="height: 4rem; overflow: auto; border: 1px solid;">
  <div style="height: 10rem;"></div>
  <button type="button">Scrolled out</button>
</div>
		`,
		offViewport: `
<button type="button" style="margin-top: 200vh;">Off viewport</button>
		`,
		occluded: `
<div style="position: relative;">
  <button type="button">Occluded</button>
  <div style="position: absolute; inset: 0; background-color: #FFB40080;"></div>
</div>
		`
	};
	const UPDATE_DEBOUNCE_MS = 100;
	const MIN_PANEL_WIDTH_FRACTION = 0.2;
	const COPY_FEEDBACK_TIMEOUT_MS = 1500;
	const TOOLTIP_OFFSET = 5;
	const TOOLTIP_SHOW_TIMEOUT_MS = 200;
	const TOOLTIP_HIDE_TIMEOUT_MS = 150;
	const SCREEN_S_MEDIA_QUERY = "(max-width: 920px)";

	customElements.define("demo-page", class extends HTMLElement {});

	renderChecks();

	const pageHost = document.querySelector("demo-page");
	const pageMain = pageHost.shadowRoot.querySelector("main");
	const pageOverlay = pageHost.shadowRoot.querySelector("[data-overlay]");
	const textareaHTMLInput = document.querySelector("textarea[name='html-input']");
	const textareaHTMLOutput = document.querySelector("textarea[name='html-output']");
	const textareaA11yTreeOutput = document.querySelector("textarea[name='a11y-tree-output']");
	const outputTextareas = [
		textareaHTMLOutput,
		textareaA11yTreeOutput
	];
	const checkPresetButtons = [ ...document.querySelectorAll("button[data-check-preset]") ];
	const checkSelectionButtons = [ ...document.querySelectorAll("button[data-check-selection]") ];
	const checkInputs = [ ...document.querySelectorAll("form[name='checks'] input[type='checkbox']") ];
	const outputTabs = textareaHTMLOutput.closest(".tabs");
	const outputTabButtons = [ ...outputTabs.querySelectorAll(".tabs-header > button") ];
	const panelContainer = document.querySelector("main");
	const panels = [ ...document.querySelectorAll(".panel") ];
	const resizers = [ ...document.querySelectorAll(".resizer") ];
	const tabs = [ ...document.querySelectorAll(".tabs") ];
	const metaElements = Object.fromEntries(
		[ ...document.querySelectorAll("[data-key]") ]
			.map(element => [ element.dataset.key, element ])
	);
	const copyButtons = [ ...document.querySelectorAll("button[data-copy]") ];
	const clearButtons = [ ...document.querySelectorAll("button[data-clear]") ];
	const tooltips = [ ...document.querySelectorAll(".tooltip") ];

	const state = {
		filtered: [],	// [ { element, reason } ]
		checks: readChecks(),
		duration: undefined,
		scrollPositions: new WeakMap(),
		updateTimeout: null
	};


	function getDefaultChecks() {
		return Object.fromEntries(
			Object.entries(window.IxDOM?.DEFAULT_INTERACTIVITY_CHECKS ?? {})
				.map(([ name, isDefault ]) => [ name, !!isDefault ])
		);
	}

	function createCheckRow(name, isChecked) {
		const id = `check-${name}`;
		const label = document.createElement("label");
		const code = document.createElement("code");
		const space = document.createElement("span");
		const input = document.createElement("input");
		const presetButton = document.createElement("button");

		label.htmlFor = id;
		code.textContent = name;
		space.className = "flex-space";
		input.type = "checkbox";
		input.id = id;
		input.name = name;
		input.checked = isChecked;
		presetButton.type = "button";
		presetButton.className = "button button--s button--dim";
		presetButton.textContent = "Try";
		presetButton.disabled = !CHECK_PRESETS[name];

		// Keep an invisible placeholder without preset, so checkboxes align
		CHECK_PRESETS[name]
			? (presetButton.dataset.checkPreset = name)
			: presetButton.classList.add("invisible");

		label.append(code, space, input, presetButton);

		return label;
	}

	function renderChecks() {
		const form = document.querySelector("form[name='checks']");
		const defaults = getDefaultChecks();
		const list = document.createElement("div");

		list.className = "checks-list";
		list.append(
			...Object.keys(defaults)
				.map(name => createCheckRow(name, defaults[name]))
		);

		form.appendChild(list);
	}

	function formatNumber(num) {
		return num.toLocaleString("en-US", {
			maximumFractionDigits: 2
		});
	}

	function formatBytes(bytes) {
		return (bytes >= 2**10)
			? `${formatNumber(bytes / 2**10)} kB`
			: `${formatNumber(bytes)} B`;
	}

	function getAccessibilityTreeRepresentation(dom) {
		const tree = new AccessibilityTree(dom)
			.build()
			.toString({
				collapseEmptyProperties: true,
				sourceStringCb: () => undefined	// Omit (verbose) source selectors
			});

		return jsyaml.dump(JSON.parse(tree), {
			lineWidth: -1
		});
	}

	function readChecks() {
		return Object.fromEntries(
			checkInputs.map(input => [ input.name, input.checked ])
		);
	}

	function updateMeta(meta) {
		for(const [key, value] of Object.entries(meta)) {
			const span = metaElements[key];

			if(!span) continue;

			span.textContent = value;
		}
	}

	function updateResultMeta() {
		const textarea = outputTabs.querySelector(".tabs-body > .active textarea");

		if(!textarea) return;

		const hasResult = textarea.value && !textarea.classList.contains("error");
		const inputSize = new Blob([ textareaHTMLInput.value ]).size;
		const outputSize = hasResult ? new Blob([ textarea.value ]).size : 0;

		updateMeta({
			duration: (state.duration !== undefined) ? formatNumber(state.duration) : "–",
			sizeRatio: (hasResult && inputSize) ? Math.round(outputSize / inputSize * 100) : "–",
			outputSize: hasResult ? formatBytes(outputSize) : "–",
			inputSize: formatBytes(inputSize),
			tokenEstimate: hasResult ? formatNumber(Math.round(outputSize / 4)) : "–"
		});
	}

	function renderMarkers() {
		pageOverlay.replaceChildren();

		// Size overlay to the scrollable area of the page content alone (collapse first), so it never
		// extends it: an overlay that toggles scrollbars would resize the page and trigger another update
		pageOverlay.style.width = "0";
		pageOverlay.style.height = "0";

		const { scrollWidth, scrollHeight } = pageHost;

		pageOverlay.style.width = `${scrollWidth}px`;
		pageOverlay.style.height = `${scrollHeight}px`;

		const hostRect = pageHost.getBoundingClientRect();
		const originLeft = hostRect.left + pageHost.clientLeft - pageHost.scrollLeft;
		const originTop = hostRect.top + pageHost.clientTop - pageHost.scrollTop;

		state.filtered
			.forEach(({ element, reason }) => {
				const rect = element.getBoundingClientRect();

				if(!rect.width || !rect.height) return;

				const marker = document.createElement("div");
				const label = document.createElement("span");

				marker.className = "marker marker--fail";
				marker.style.left = `${rect.left - originLeft}px`;
				marker.style.top = `${rect.top - originTop}px`;
				marker.style.width = `${rect.width}px`;
				marker.style.height = `${rect.height}px`;
				label.className = "marker-label";
				label.textContent = reason;

				marker.appendChild(label);
				pageOverlay.appendChild(marker);
			});
	}

	function updateResults() {
		clearTimeout(state.updateTimeout);

		const filtered = [];

		let values;
		let isError = false;
		let keptCount = 0;

		const start = performance.now();
		try {
			const interactiveDOM = IxDOM.filterInteractive(
				pageMain,
				state.checks,
				{
					onNonInteractive: (element, reason) => {
						(element !== pageMain)
							&& filtered.push({ element, reason });
					}
				}
			);

			keptCount = interactiveDOM.querySelectorAll("*").length;
			values = [
				interactiveDOM.innerHTML.trim(),
				getAccessibilityTreeRepresentation(interactiveDOM)
			];
		} catch(err) {
			values = outputTextareas.map(() => err?.message ?? String(err));
			isError = true;
		}
		const duration = performance.now() - start;

		state.filtered = filtered;

		renderMarkers();

		const elementCount = pageMain.querySelectorAll("*").length;

		updateMeta({
			keptRatio: elementCount ? Math.round(keptCount / elementCount * 100) : "–",
			keptCount: formatNumber(keptCount),
			elementCount: formatNumber(elementCount)
		});

		// Unchanged output keeps the displayed state (incl. duration) stable
		// (always record once: browsers may restore textarea values upon reload)
		const isUnchanged = outputTextareas
			.every((textarea, i) => {
				return textarea.value === values[i]
					&& textarea.classList.contains("error") === isError;
			});

		if(!isUnchanged || state.duration === undefined) {
			outputTextareas
				.forEach((textarea, i) => {
					textarea.value = values[i];

					textarea.classList.toggle("error", isError);
				});

			state.duration = duration;
		}

		updateResultMeta();	// Input size may change with unchanged output
	}

	function scheduleUpdate() {
		clearTimeout(state.updateTimeout);

		state.updateTimeout = setTimeout(updateResults, UPDATE_DEBOUNCE_MS);
	}

	function renderPage() {
		pageMain.innerHTML = textareaHTMLInput.value;

		scheduleUpdate();
	}

	function appendHTML(html) {
		// No auto-scroll: scrolling would distort results of position-related checks (e.g., offViewport)
		textareaHTMLInput.value = [ textareaHTMLInput.value.trimEnd(), html.trim() ]
			.filter(Boolean)
			.join("\n");

		renderPage();
	}

	function setChecks(checks) {
		checkInputs
			.forEach(input => {
				input.checked = !!checks[input.name];
			});

		state.checks = readChecks();

		scheduleUpdate();
	}

	function setupTabs() {
		tabs
			.map(tabs => ({
				buttons: [ ...tabs.querySelectorAll(".tabs-header > button") ],
				tabViews: [ ...tabs.querySelectorAll(".tabs-body > *") ]
			}))
			.forEach(({ buttons, tabViews }) => {
				const activateTab = index => {
					buttons
						.forEach((button, i) => {
							button.classList.toggle("active", i == index);
						});
					tabViews
						.forEach((tabView, i) => {
							tabView.classList.toggle("active", i == index);
						});
				};

				buttons.forEach((button, i) => {
					button
						.addEventListener("click", () => {
							activateTab(i);
						});
				});

				activateTab(0);
			});
	}

	function setupResultMeta() {
		outputTabButtons
			.forEach(button => {
				button.addEventListener("click", updateResultMeta);
			});
	}

	function setupCopyButtons() {
		copyButtons
			.forEach(button => {
				const textarea = document.querySelector(`textarea[name='${button.dataset.copy}']`);
				const label = button.textContent;

				button
					.addEventListener("click", async () => {
						try {
							await navigator.clipboard.writeText(textarea.value);

							button.textContent = "Copied";
						} catch {
							button.textContent = "Failed";
						}

						setTimeout(() => {
							button.textContent = label;
						}, COPY_FEEDBACK_TIMEOUT_MS);
					});
			});
	}

	function setupClearButtons() {
		clearButtons
			.forEach(button => {
				const textarea = document.querySelector(`textarea[name='${button.dataset.clear}']`);

				button
					.addEventListener("click", () => {
						textarea.value = "";

						textarea.focus();
						textarea.dispatchEvent(new Event("input"));
					});
			});
	}

	function setupHTMLInput() {
		textareaHTMLInput.addEventListener("input", renderPage);
	}

	function setupChecks() {
		checkInputs
			.forEach(input => {
				input
					.addEventListener("change", () => {
						state.checks = readChecks();

						scheduleUpdate();
					});
			});

		checkSelectionButtons
			.forEach(button => {
				button
					.addEventListener("click", () => {
						const isChecked = (button.dataset.checkSelection === "all");

						setChecks(
							Object.fromEntries(
								Object.keys(getDefaultChecks())
									.map(name => [ name, isChecked ])
							)
						);
					});
			});

		checkPresetButtons
			.forEach(button => {
				const name = button.dataset.checkPreset;

				button
					.addEventListener("click", () => {
						setChecks({
							...state.checks,
							[name]: true
						});

						appendHTML(CHECK_PRESETS[name]);
					});
			});
	}

	function setupLiveUpdates() {
		const handleScroll = e => {
			// Ignore scroll events that leave the position unchanged (e.g., temporary scrolls during checks)
			const target = e.target;
			const position = `${target.scrollLeft},${target.scrollTop}`;

			if(e.type === "scroll" && state.scrollPositions.get(target) === position) return;

			state.scrollPositions.set(target, position);

			scheduleUpdate();
		};

		for(const type of [ "scroll", "scrollend" ]) {
			pageHost.addEventListener(type, handleScroll, { passive: true });
			pageHost.shadowRoot.addEventListener(type, handleScroll, { capture: true, passive: true });
		}

		// Toggling DETAILS changes rendering without any edit
		pageMain.addEventListener("toggle", scheduleUpdate, { capture: true });

		new ResizeObserver(scheduleUpdate)
			.observe(pageHost);
	}

	function setupTooltips() {
		tooltips
			.forEach(tooltip => {
				const content = tooltip.querySelector(".tooltip-content");

				let timeout;

				const show = (delay = 0) => {
					clearTimeout(timeout);

					if(content.matches(":popover-open")) return;

					timeout = setTimeout(() => {
						const isScreenS = matchMedia(SCREEN_S_MEDIA_QUERY).matches;

						content.style.width = isScreenS
							? `${document.documentElement.clientWidth - 2 * TOOLTIP_OFFSET}px`
							: "";
						content.style.maxWidth = isScreenS
							? "none"
							: "";

						content.showPopover();

						const rect = tooltip.getBoundingClientRect();
						const top = Math.min(rect.top, innerHeight - TOOLTIP_OFFSET - content.offsetHeight);
						const left = isScreenS
							? TOOLTIP_OFFSET
							: (rect.right + TOOLTIP_OFFSET + content.offsetWidth > innerWidth)
								? rect.left - TOOLTIP_OFFSET - content.offsetWidth
								: rect.right + TOOLTIP_OFFSET;

						content.style.top = `${Math.max(TOOLTIP_OFFSET, top)}px`;
						content.style.left = `${Math.max(TOOLTIP_OFFSET, left)}px`;
					}, delay);
				};

				const hide = (delay = 0) => {
					clearTimeout(timeout);

					timeout = setTimeout(() => {
						content.matches(":popover-open")
							&& content.hidePopover();
					}, delay);
				};

				tooltip
					.addEventListener("pointerenter", e => {
						if(e.pointerType !== "mouse") return;

						show(TOOLTIP_SHOW_TIMEOUT_MS);
					});
				tooltip
					.addEventListener("pointerleave", e => {
						if(e.pointerType !== "mouse") return;

						hide(TOOLTIP_HIDE_TIMEOUT_MS);
					});
				tooltip
					.addEventListener("pointerup", e => {
						if(e.pointerType === "mouse" || content.contains(e.target)) return;

						content.matches(":popover-open")
							? hide()
							: show();
					});
				tooltip
					.addEventListener("click", e => {
						// Tooltips sit inside labels: do not toggle the labelled checkbox (links still work)
						if(e.target.closest("a")) return;

						e.preventDefault();
					});
				document
					.addEventListener("pointerdown", e => {
						if(e.pointerType === "mouse" || tooltip.contains(e.target)) return;

						hide();
					});
			});
	}

	function setupResizers() {
		let fractions = panels.map(() => 1 / panels.length);

		const applyLayout = () => {
			panelContainer.style.gridTemplateColumns = fractions
				.map(f => `minmax(0, ${f}fr)`)
				.join(" var(--space-s) ");
		};

		const stopResizing = (resizer, e) => {
			if(resizer.hasPointerCapture(e.pointerId)) {
				resizer.releasePointerCapture(e.pointerId);
			}

			document.body.classList.remove("resizing");
		};

		applyLayout();

		resizers
			.forEach((resizer, i) => {
				let startX, startA, startB;

				resizer
					.addEventListener("pointerdown", e => {
						resizer.setPointerCapture(e.pointerId);

						document.body.classList.add("resizing");

						startX = e.clientX;
						startA = fractions[i];
						startB = fractions[i + 1];
					});

				resizer
					.addEventListener("pointermove", e => {
						if(!resizer.hasPointerCapture(e.pointerId)) return;

						const style = getComputedStyle(panelContainer);
						const resizerTotal = resizers.reduce((sum, r) => sum + r.offsetWidth, 0);
						const available = panelContainer.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - resizerTotal;

						if(available <= 0) return;

						const delta = (e.clientX - startX) / available;
						const pair = startA + startB;
						const min = Math.min(MIN_PANEL_WIDTH_FRACTION, pair / 2);
						const a = Math.min(Math.max(startA + delta, min), pair - min);

						fractions[i] = a;
						fractions[i + 1] = pair - a;

						applyLayout();
					});

				resizer
					.addEventListener("pointerup", e => {
						stopResizing(resizer, e);
					});
				resizer
					.addEventListener("pointercancel", e => {
						stopResizing(resizer, e);
					});
			});
	}


	setupTabs();
	setupResultMeta();
	setupCopyButtons();
	setupClearButtons();
	setupHTMLInput();
	setupChecks();
	setupLiveUpdates();
	setupTooltips();
	setupResizers();

	textareaHTMLInput.value ||= DEFAULT_HTML_INPUT;

	renderPage();
	updateResultMeta();

	document.body
		.classList
		.add("ready");
})();