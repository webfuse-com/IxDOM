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
	const DEFAULT_TARGET_SELECTOR = "button";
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
	const MAX_DESCRIPTION_TEXT_LENGTH = 40;
	const MIN_PANEL_WIDTH_FRACTION = 0.2;
	const COPY_FEEDBACK_TIMEOUT_MS = 1500;
	const TOOLTIP_OFFSET = 5;
	const TOOLTIP_SHOW_TIMEOUT_MS = 200;
	const TOOLTIP_HIDE_TIMEOUT_MS = 150;
	const SCREEN_S_MEDIA_QUERY = "(max-width: 920px)";
	const CHECK_TABLE_COUNT = 2;

	customElements.define("demo-page", class extends HTMLElement {});

	renderChecks();

	const pageHost = document.querySelector("demo-page");
	const pageMain = pageHost.shadowRoot.querySelector("main");
	const pageOverlay = pageHost.shadowRoot.querySelector("[data-overlay]");
	const textareaHTMLInput = document.querySelector("textarea[name='html-input']");
	const textareaCheckOutput = document.querySelector("textarea[name='check-output']");
	const textareaFilterOutput = document.querySelector("textarea[name='filter-output']");
	const targetInput = document.querySelector("input[name='target']");
	const checkPresetButtons = [ ...document.querySelectorAll("button[data-check-preset]") ];
	const checkSelectionButtons = [ ...document.querySelectorAll("button[data-check-selection]") ];
	const checkInputs = [ ...document.querySelectorAll("form[name='checks'] input[type='checkbox']") ];
	const outputTabs = textareaCheckOutput.closest(".tabs");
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

	const runners = {
		checkInteractivity: {
			textareas: [ textareaCheckOutput ],
			getDuration: () => state.checkDuration,	// Checks run upfront for all panels
			run: () => {
				getTargetElements();	// Throws on invalid selector

				return [
					state.matches
						.map(({ element, result }) => {
							return describeElement(element, `(${formatResult(result)})`);
						})
						.join("\n")
						|| "No elements match the target selector."
				];
			}
		},
		filterInteractive: {
			textareas: [ textareaFilterOutput ],
			run: () => {
				const interactiveDOM = IxDOM.filterInteractive(
					pageMain,
					state.checks
				);

				return [ interactiveDOM.innerHTML.trim() ];
			}
		}
	};

	const state = {
		matches: [],	// [ { element, result } ]
		checks: readChecks(),
		durations: {},
		checkDuration: 0,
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
		const row = document.createElement("tr");
		const labelCell = document.createElement("td");
		const inputCell = document.createElement("td");
		const presetCell = document.createElement("td");
		const label = document.createElement("label");
		const code = document.createElement("code");
		const input = document.createElement("input");

		label.htmlFor = id;
		code.textContent = name;
		input.type = "checkbox";
		input.id = id;
		input.name = name;
		input.checked = isChecked;

		if(CHECK_PRESETS[name]) {
			const button = document.createElement("button");

			button.type = "button";
			button.className = "button button--s button--dim";
			button.dataset.checkPreset = name;
			button.textContent = "Try";

			presetCell.appendChild(button);
		}

		label.appendChild(code);
		labelCell.appendChild(label);
		inputCell.appendChild(input);
		row.append(labelCell, inputCell, presetCell);

		return row;
	}

	function renderChecks() {
		const form = document.querySelector("form[name='checks']");
		const defaults = getDefaultChecks();
		const names = Object.keys(defaults);

		if(!names.length) {
			const message = document.createElement("small");

			message.className = "text-dim";
			message.textContent = window.IxDOM
				? "No checks available (IxDOM.DEFAULT_INTERACTIVITY_CHECKS is empty)."
				: "IxDOM failed to load: no checks available.";

			form.appendChild(message);

			return;
		}

		const rowsPerTable = Math.ceil(names.length / CHECK_TABLE_COUNT);

		for(let i = 0; i < names.length; i += rowsPerTable) {
			const table = document.createElement("table");

			names
				.slice(i, i + rowsPerTable)
				.forEach(name => {
					table.appendChild(createCheckRow(name, defaults[name]));
				});

			form.appendChild(table);
		}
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

	function getDirectText(element) {
		return [ ...element.childNodes ]
			.filter(node => node.nodeType == Node.TEXT_NODE)
			.map(node => node.textContent.trim())
			.filter(Boolean)
			.join(" ");
	}

	function getElementIndex(element) {
		const index = [ ...pageMain.querySelectorAll("*") ].indexOf(element);

		return (index >= 0) ? index : "–";
	}

	function describeElement(element, annotation) {
		const text = getDirectText(element);
		const truncatedText = (text.length > MAX_DESCRIPTION_TEXT_LENGTH)
			? `${text.slice(0, MAX_DESCRIPTION_TEXT_LENGTH)}…`
			: text;

		return [
			`[${getElementIndex(element)}]`,
			...(annotation ? [ annotation ] : []),
			element.tagName.toUpperCase(),
			...(truncatedText ? [ `"${truncatedText}"` ] : [])
		].join(" ");
	}

	function formatResult(result) {
		return result.isInteractive
			? "✓"
			: `✕ ${result.reason}`;
	}

	function readChecks() {
		return Object.fromEntries(
			checkInputs.map(input => [ input.name, input.checked ])
		);
	}

	function getTargetElements() {
		const selector = targetInput.value.trim() || DEFAULT_TARGET_SELECTOR;

		try {
			return [ ...pageMain.querySelectorAll(selector) ];
		} catch {
			throw new Error(`Invalid target selector '${selector}'.`);
		}
	}

	function updateMeta(meta) {
		for(const [key, value] of Object.entries(meta)) {
			const span = metaElements[key];

			if(!span) continue;

			span.textContent = value;
		}
	}

	function updateResultMeta() {
		const view = outputTabs.querySelector(".tabs-body > .active");

		if(!view) return;

		const name = view.dataset.output;
		const textarea = view.querySelector("textarea");
		const duration = state.durations[name];
		const hasResult = textarea.value && !textarea.classList.contains("error");
		const inputSize = new Blob([ textareaHTMLInput.value ]).size;
		const outputSize = hasResult ? new Blob([ textarea.value ]).size : 0;

		updateMeta({
			duration: (duration !== undefined) ? formatNumber(duration) : "–",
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

		state.matches
			.forEach(({ element, result }) => {
				const rect = element.getBoundingClientRect();

				if(!rect.width || !rect.height) return;

				const marker = document.createElement("div");
				const label = document.createElement("span");

				marker.className = `marker ${result.isInteractive ? "marker--pass" : "marker--fail"}`;
				marker.style.left = `${rect.left - originLeft}px`;
				marker.style.top = `${rect.top - originTop}px`;
				marker.style.width = `${rect.width}px`;
				marker.style.height = `${rect.height}px`;
				label.className = "marker-label";
				label.textContent = `[${getElementIndex(element)}] (${formatResult(result)})`;

				marker.appendChild(label);
				pageOverlay.appendChild(marker);
			});
	}

	function updateInteractivity() {
		clearTimeout(state.updateTimeout);

		let elements = [];
		try {
			elements = getTargetElements();
		} catch {}

		const start = performance.now();

		state.matches = window.IxDOM
			? elements
				.map(element => ({
					element,
					result: IxDOM.checkInteractivity(element, state.checks)
				}))
			: [];

		state.checkDuration = performance.now() - start;

		renderMarkers();

		updateMeta({
			targetCount: formatNumber(state.matches.length),
			interactiveCount: formatNumber(
				state.matches
					.filter(({ result }) => result.isInteractive)
					.length
			)
		});

		// All results update at once (live)
		Object.keys(runners)
			.forEach(run);

		updateResultMeta();	// Input size may change with unchanged output
	}

	function scheduleUpdate() {
		clearTimeout(state.updateTimeout);

		state.updateTimeout = setTimeout(updateInteractivity, UPDATE_DEBOUNCE_MS);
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

	function run(name) {
		const { textareas, run, getDuration } = runners[name];

		let values;
		let isError = false;

		const start = performance.now();
		try {
			values = run();
		} catch(err) {
			values = textareas.map(() => err?.message ?? String(err));
			isError = true;
		}
		const duration = getDuration?.() ?? (performance.now() - start);

		// Unchanged output keeps the displayed state (incl. duration) stable
		const isUnchanged = textareas
			.every((textarea, i) => {
				return textarea.value === values[i]
					&& textarea.classList.contains("error") === isError;
			});

		// (always record once: browsers may restore textarea values upon reload)
		if(isUnchanged && state.durations[name] !== undefined) return;

		textareas
			.forEach((textarea, i) => {
				textarea.value = values[i];

				textarea.classList.toggle("error", isError);
			});

		state.durations[name] = duration;

		updateResultMeta();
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

	function setupTarget() {
		targetInput.addEventListener("input", scheduleUpdate);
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
						const selection = button.dataset.checkSelection;

						setChecks(
							Object.fromEntries(
								Object.entries(getDefaultChecks())
									.map(([ name, isDefault ]) => [
										name,
										(selection === "defaults") ? isDefault : (selection === "all")
									])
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
	setupTarget();
	setupChecks();
	setupLiveUpdates();
	setupTooltips();
	setupResizers();

	textareaHTMLInput.value ||= DEFAULT_HTML_INPUT;
	targetInput.value ||= DEFAULT_TARGET_SELECTOR;

	renderPage();
	updateResultMeta();

	document.body
		.classList
		.add("ready");
})();