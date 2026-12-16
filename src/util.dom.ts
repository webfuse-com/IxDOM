export type Box = [ number, number, number, number ];


const CONTAINER_POSITION_VALUES: string[] = [ "relative", "absolute", "fixed", "sticky" ];
const FIXED_CONTAINING_BLOCK_STYLES: [ string, string ][] = [
    [ "transform", "none" ],
    [ "translate", "none" ],
    [ "rotate", "none" ],
    [ "scale", "none" ],
    [ "perspective", "none" ],
    [ "filter", "none" ],
    [ "backdrop-filter", "none" ],
    [ "transform-style", "flat" ],
    [ "content-visibility", "visible" ]
];
const FIXED_CONTAINING_BLOCK_CONTAIN_PATTERN: RegExp = /layout|paint|strict|content/;
// Not a containing block in every engine version: assumed, so that no element is taken for fixed to the viewport by mistake
const FIXED_CONTAINING_BLOCK_CONTAINER_TYPE_PATTERN: RegExp = /size/;
const FIXED_CONTAINING_BLOCK_WILL_CHANGE_PATTERN: RegExp = /transform|perspective|filter|translate|rotate|scale|contain|content-visibility/;
const CIRCLE_SHAPE_VALUES: string[] = [ "circle", "circ" ];
const POLYGON_SHAPE_VALUES: string[] = [ "poly", "polygon" ];
const ACTIVATABLE_ROLES: string[] = [
    "button", "link", "checkbox", "radio", "switch", "tab", "option", "treeitem",
    "menuitem", "menuitemcheckbox", "menuitemradio"
];
const MATRIX_PATTERN: RegExp = /^matrix(3d)?\(([^)]+)\)$/;
const CONTAINED_POSITION_VALUES: string[] = [ "absolute", "fixed" ];
const CLIP_OVERFLOW_VALUES: string[] = [ "clip" ];
const SCROLL_OVERFLOW_VALUES: string[] = [ "hidden", "auto", "scroll" ];
const NON_OVERFLOW_DISPLAY_VALUES: string[] = [ "inline", "contents" ];
const MAX_BOX_TARGET_CANDIDATES: number = 64;
const REGISTRY_KEY: symbol = Symbol.for("IxDOM.registry");

// Node.ELEMENT_NODE and Node.DOCUMENT_FRAGMENT_NODE, without needing a global Node
const ELEMENT_NODE: number = 1;
const DOCUMENT_FRAGMENT_NODE: number = 11;

// Only forms and documents expose named items that shadow their DOM members (e.g., <input name="matches">)
type ShadowedKind = "element" | "document";

const SHADOWED_PROTOTYPE_NAMES: Record<ShadowedKind, string[]> = {
    element: [ "HTMLElement", "Element", "Node", "EventTarget" ],
    document: [ "Document", "Node", "EventTarget" ]
};
const FOREIGN_FORM_TAG: string = "[object HTMLFormElement]";
const FOREIGN_DOCUMENT_TAGS: string[] = [ "[object HTMLDocument]", "[object Document]", "[object XMLDocument]" ];

const hasOwnProperty: (this: object, property: string) => boolean = Object.prototype.hasOwnProperty;
const nativeDescriptors: Record<ShadowedKind, Map<string, PropertyDescriptor | null>> = {
    element: new Map(),
    document: new Map()
};
const foreignKinds: WeakMap<object, ShadowedKind | null> = new WeakMap();
const clonedShadowRoots: WeakMap<Element, ShadowRoot> = new WeakMap();


/**
 * State shared by all instances of the library within a realm, and readable across same-origin realms.
 */
export interface Registry {
    closedShadowRoots: WeakMap<Element, ShadowRoot>;
    isExposingClosedShadowRoots: boolean;
    scroll?: unknown;
}

/**
 * Layout metrics of what scrolls (a scroll container or the viewport). They hold while the DOM does not change,
 * whatever the scroll positions.
 */
export interface Scroller {
    element: Element;
    clientWidth: number;
    clientHeight: number;
    scrollWidth: number;
    scrollHeight: number;
    // Whether an axis may run reversed (e.g., RTL or column-reverse), resolved once needed
    isReversible?: boolean;
}

/**
 * Ancestor that clips or scrolls what it contains.
 */
export interface OverflowContainer extends Scroller {
    style: CSSStyleDeclaration;
    // overflow: clip
    isClipX: boolean;
    isClipY: boolean;
    // Clips: also a scroll container without a box to scroll into
    clipsX: boolean;
    clipsY: boolean;
    // Scroll container on the axis
    scrollsX: boolean;
    scrollsY: boolean;
    // ... with overflow to scroll to
    isScrollableX: boolean;
    isScrollableY: boolean;
    offsetWidth: number | undefined;
    offsetHeight: number | undefined;
    clientLeft: number;
    clientTop: number;
}

export interface OverflowChain {
    // Overflow containers along the containing block chain, innermost first
    containers: OverflowContainer[];
    // The chain ends at an ancestor that is fixed to the viewport: not moved by scrolling the document
    isViewportFixed: boolean;
}


export const registry: Registry = ((globalThis as any)[REGISTRY_KEY] ??= {
    closedShadowRoots: new WeakMap(),
    isExposingClosedShadowRoots: false
});


/**
 * Global DOM interface by name, undefined where there is none (e.g., in Node without a DOM installed).
 */
function getGlobalInterface(name: string): Function | undefined {
    const value: unknown = (globalThis as any)[name];

    return (typeof value === "function") ? value : undefined;
}

function isInstanceOf(value: unknown, name: string): boolean {
    const constructor: Function | undefined = getGlobalInterface(name);

    return !!constructor && (value instanceof constructor);
}

const supportsSelector = (selector: string): boolean => {
    try {
        document.createElement("div").matches(selector);

        return true;
    } catch {
        return false;
    }
};

export const MODAL_DIALOG_SELECTOR: string = supportsSelector("dialog:modal") ? "dialog:modal" : "";
export const TOP_LAYER_SELECTOR: string = [ ":modal", ":popover-open", ":fullscreen" ]
    .filter(supportsSelector)
    .join(",");

const openOrClosedShadowRoot: ((element: Element) => ShadowRoot | null) | undefined =
    (globalThis as any).chrome?.dom?.openOrClosedShadowRoot;

let sessionCaches: Map<string, Map<unknown, unknown>> | null = null;


function getShadowedKind(node: Node): ShadowedKind | null {
    if(isInstanceOf(node, "HTMLFormElement")) return "element";
    if(isInstanceOf(node, "Element")) return null;
    if(isInstanceOf(node, "Document")) return "document";
    if(isInstanceOf(node, "Node")) return null;

    // Node of another realm (e.g., within a frame), or no DOM in this realm
    let kind: ShadowedKind | null | undefined = foreignKinds.get(node);

    if(kind === undefined) {
        const tag: string = Object.prototype.toString.call(node);

        kind = (tag === FOREIGN_FORM_TAG)
            ? "element"
            : (FOREIGN_DOCUMENT_TAGS.includes(tag) ? "document" : null);

        foreignKinds.set(node, kind);
    }

    return kind;
}

/**
 * Prototypes holding the DOM members of a kind of node, resolved when needed: none without a DOM.
 */
function getShadowedPrototypes(kind: ShadowedKind): object[] {
    return SHADOWED_PROTOTYPE_NAMES[kind]
        .map((name: string) => getGlobalInterface(name)?.prototype as object | undefined)
        .filter((prototype: object | undefined): prototype is object => !!prototype);
}

function getNativeDescriptor(kind: ShadowedKind, property: string): PropertyDescriptor | null {
    const descriptors: Map<string, PropertyDescriptor | null> = nativeDescriptors[kind];

    let descriptor: PropertyDescriptor | null | undefined = descriptors.get(property);

    if(descriptor === undefined) {
        const prototypes: object[] = getShadowedPrototypes(kind);

        descriptor = null;

        for(const prototype of prototypes) {
            descriptor = Object.getOwnPropertyDescriptor(prototype, property) ?? null;

            if(descriptor) break;
        }

        // Nothing to cache until a DOM is there to look in
        if(prototypes.length) {
            descriptors.set(property, descriptor);
        }
    }

    return descriptor;
}

function isTranslation(transform: string): boolean {
    const match: RegExpMatchArray | null = transform.match(MATRIX_PATTERN);

    if(!match) return false;

    const values: number[] = (match[2] as string)
        .split(",")
        .map((value: string) => parseFloat(value));

    return match[1]
        ? [ 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0 ].every((value: number, index: number) => values[index] === value) && (values[15] === 1)
        : (values[0] === 1) && (values[1] === 0) && (values[2] === 0) && (values[3] === 1);
}

/**
 * Whether a style scales, flips, rotates or otherwise distorts the box beyond moving it.
 */
function isDistorting(style: CSSStyleDeclaration): boolean {
    const transform: string = style.transform;

    if(transform && (transform !== "none") && !isTranslation(transform)) return true;

    const rotate: string = style.rotate;

    if(rotate && (rotate !== "none") && (parseFloat(rotate) !== 0)) return true;

    const scale: string = style.scale;

    if(scale && (scale !== "none") && scale.split(" ").some((value: string) => parseFloat(value) !== 1)) return true;

    const zoom: string = (style as any).zoom;

    return !!zoom && (zoom !== "normal") && (parseFloat(zoom) !== 1);
}

function getAreaRect(area: HTMLAreaElement): DOMRect {
    const image: Element | null = getMapImage(area);

    if(!image) return area.getBoundingClientRect();

    const imageRect: DOMRect = image.getBoundingClientRect();
    const imageStyle: CSSStyleDeclaration = getComputedStyle(image);
    const paddingLeft: number = parseFloat(imageStyle.paddingLeft);
    const paddingTop: number = parseFloat(imageStyle.paddingTop);
    const width: number = image.clientWidth - paddingLeft - parseFloat(imageStyle.paddingRight);
    const height: number = image.clientHeight - paddingTop - parseFloat(imageStyle.paddingBottom);
    const coords: number[] = area.coords
        .split(/[\s,]+/)
        .filter((coord: string) => !!coord)
        .map((coord: string) => parseFloat(coord) || 0);
    const shape: string = area.shape.toLowerCase();

    let box: Box = [ 0, 0, width, height ];

    if(CIRCLE_SHAPE_VALUES.includes(shape)) {
        const [ x = 0, y = 0, radius = 0 ]: number[] = coords;

        box = [ x - radius, y - radius, x + radius, y + radius ];
    } else if(POLYGON_SHAPE_VALUES.includes(shape)) {
        const xs: number[] = coords.filter((_: number, index: number) => !(index % 2));
        const ys: number[] = coords.filter((_: number, index: number) => !!(index % 2));

        box = ys.length
            ? [ Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys) ]
            : [ 0, 0, 0, 0 ];
    } else if(shape !== "default") {
        const [ x1 = 0, y1 = 0, x2 = 0, y2 = 0 ]: number[] = coords;

        box = [ Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2) ];
    }

    const left: number = Math.min(width, Math.max(0, box[0]));
    const top: number = Math.min(height, Math.max(0, box[1]));

    return new DOMRect(
        imageRect.left + image.clientLeft + paddingLeft + left,
        imageRect.top + image.clientTop + paddingTop + top,
        Math.max(0, Math.min(width, box[2]) - left),
        Math.max(0, Math.min(height, box[3]) - top)
    );
}


/**
 * Read a property as defined by the DOM, even where a form control or named item shadows it.
 */
export function readProperty<T>(node: Node, property: string): T | undefined {
    // DOM members live on prototypes: an own property is either a named item shadowing one, or an expando
    if(!hasOwnProperty.call(node, property)) return (node as any)[property];

    const kind: ShadowedKind | null = getShadowedKind(node);
    const descriptor: PropertyDescriptor | null = kind && getNativeDescriptor(kind, property);

    if(!descriptor) return (node as any)[property];

    return (descriptor.get ? descriptor.get.call(node) : descriptor.value) as T | undefined;
}

/**
 * Call a method as defined by the DOM, even where a form control or named item shadows it.
 */
export function callMethod<T>(node: Node, method: string, ...args: unknown[]): T {
    if(!hasOwnProperty.call(node, method)) return (node as any)[method](...args);

    const kind: ShadowedKind | null = getShadowedKind(node);
    const descriptor: PropertyDescriptor | null = kind && getNativeDescriptor(kind, method);

    return (descriptor?.value ?? (node as any)[method]).apply(node, args);
}

export function matches(element: Element, selector: string): boolean {
    return callMethod<boolean>(element, "matches", selector);
}

export function getAttribute(element: Element, name: string): string | null {
    return callMethod<string | null>(element, "getAttribute", name);
}

export function getTagName(element: Element): string {
    return readProperty<string>(element, "tagName") as string;
}

export function getRect(element: Element): DOMRect {
    return callMethod<DOMRect>(element, "getBoundingClientRect");
}

export function getOwnerDocument(node: Node): Document {
    return readProperty<Document>(node, "ownerDocument") as Document;
}

/**
 * Parent in the flat tree: slotted elements render within their slot, shadow trees within their host.
 */
export function getParentElement(element: Element | null): Element | null {
    if(!element) return null;

    const slot: Element | null | undefined = readProperty<Element | null>(element, "assignedSlot");

    if(slot) return slot;

    const parent: Element | null | undefined = readProperty<Element | null>(element, "parentElement");

    if(parent) return parent;

    const root: ShadowRoot = callMethod<Node>(element, "getRootNode") as ShadowRoot;

    return ((root?.nodeType === DOCUMENT_FRAGMENT_NODE) && root.host) ? root.host : null;
}

/**
 * Whether an element is, or is a flat tree descendant of, an ancestor.
 */
export function composedContains(ancestor: Element, element: Element | null): boolean {
    for(let current: Element | null = element; current; current = getParentElement(current)) {
        if(current === ancestor) return true;
    }

    return false;
}

export function closestComposed(element: Element | null, predicate: (element: Element) => boolean): Element | null {
    for(let current: Element | null = element; current; current = getParentElement(current)) {
        if(predicate(current)) return current;
    }

    return null;
}

/**
 * Reuse derived facts about the DOM for all checks within the callback (DOM must not change meanwhile).
 */
export function withSession<T>(callback: () => T): T {
    if(sessionCaches) return callback();

    sessionCaches = new Map();

    try {
        return callback();
    } finally {
        sessionCaches = null;
    }
}

export function getSessionCache(name: string): Map<unknown, unknown> | null {
    if(!sessionCaches) return null;

    let cache: Map<unknown, unknown> | undefined = sessionCaches.get(name);

    if(!cache) {
        cache = new Map();

        sessionCaches.set(name, cache);
    }

    return cache;
}

export function memoize<K, V>(name: string, key: K, compute: () => V): V {
    const cache: Map<unknown, unknown> | null = getSessionCache(name);

    if(!cache) return compute();

    if(!cache.has(key)) {
        cache.set(key, compute());
    }

    return cache.get(key) as V;
}

/**
 * Record closed shadow roots attached from now on, so they can be traversed.
 */
export function exposeClosedShadowRoots(): void {
    if(registry.isExposingClosedShadowRoots) return;

    const ElementInterface: Function | undefined = getGlobalInterface("Element");

    // No DOM (yet): nothing to record
    if(!ElementInterface) return;

    registry.isExposingClosedShadowRoots = true;

    const prototype: Element = ElementInterface.prototype;

    prototype.attachShadow = new Proxy(prototype.attachShadow, {
        apply(target: Element["attachShadow"], thisArg: Element, args: [ ShadowRootInit ]): ShadowRoot {
            const shadowRoot: ShadowRoot = Reflect.apply(target, thisArg, args);

            if(shadowRoot.mode === "closed") {
                registry.closedShadowRoots.set(thisArg, shadowRoot);
            }

            return shadowRoot;
        }
    });
}

export function getShadowRoot(element: Element): ShadowRoot | null {
    const shadowRoot: ShadowRoot | null = readProperty<ShadowRoot | null>(element, "shadowRoot")
        ?? registry.closedShadowRoots.get(element)
        ?? (element as any).openOrClosedShadowRoot
        ?? openOrClosedShadowRoot?.(element)
        ?? null;

    if(shadowRoot || isInstanceOf(element, "Element")) return shadowRoot;

    // Element of another realm: closed shadow roots are recorded by the instance exposing them there
    try {
        const view: any = getOwnerDocument(element)?.defaultView;

        return (view?.[REGISTRY_KEY] as Registry | undefined)?.closedShadowRoots.get(element) ?? null;
    } catch {
        return null;
    }
}

export function getVirtualShadowRoot(virtualElement: Element): ShadowRoot | null {
    return getShadowRoot(virtualElement) ?? clonedShadowRoots.get(virtualElement) ?? null;
}

/**
 * Clone a shadow host by itself. Importing it would copy a clonable shadow root along with it, which is
 * neither serializable nor to be replaced by one that is.
 */
function cloneHost(node: Element, targetDocument: Document): Element {
    try {
        const clone: Element = targetDocument.createElementNS(node.namespaceURI, node.localName);

        // As nodes: attribute names off the parser need not be valid to set by name (e.g., @click)
        for(const attribute of node.attributes) {
            clone.setAttributeNode(targetDocument.importNode(attribute, true));
        }

        return clone;
    } catch {
        return targetDocument.importNode(node, false);
    }
}

export function cloneWithShadow(node: Element, targetDocument: Document): Element {
    const shadow: ShadowRoot | null = getShadowRoot(node);
    const clone: Element = shadow ? cloneHost(node, targetDocument) : targetDocument.importNode(node, false);

    if(shadow) {
        let clonedShadow: ShadowRoot | null = null;

        try {
            clonedShadow = clone.attachShadow({
                mode: shadow.mode,
                serializable: true
            });
        } catch {
            // Copied along with the host after all
            clonedShadow = getShadowRoot(clone);

            clonedShadow?.replaceChildren();
        }

        if(clonedShadow) {
            clonedShadowRoots.set(clone, clonedShadow);

            for(const child of shadow.childNodes) {
                clonedShadow.appendChild(
                    (child.nodeType === ELEMENT_NODE)
                        ? cloneWithShadow(child as Element, targetDocument)
                        : targetDocument.importNode(child, true)
                );
            }
        }
    }

    for(const child of readProperty<NodeListOf<ChildNode>>(node, "childNodes") as NodeListOf<ChildNode>) {
        if(child.nodeType === ELEMENT_NODE) {
            clone.appendChild(cloneWithShadow(child as Element, targetDocument));
        } else {
            clone.appendChild(targetDocument.importNode(child, true));
        }
    }

    return clone;
}

export function isModalDialog(element: Element): boolean {
    return !!MODAL_DIALOG_SELECTOR
        && (getTagName(element).toUpperCase() === "DIALOG")
        && matches(element, ":modal");
}

export function isInTopLayer(element: Element): boolean {
    return !!TOP_LAYER_SELECTOR && matches(element, TOP_LAYER_SELECTOR);
}

export function isFocusable(element: Element): boolean {
    return ((readProperty<number>(element, "tabIndex") ?? -1) >= 0)
        || callMethod<boolean>(element, "hasAttribute", "tabindex")
        || (readProperty<boolean>(element, "isContentEditable") === true);
}

/**
 * Whether clicking an element (or its contents) presumably activates it: a control, link, label or the like.
 * Used to tell contents of a control from contents that merely sit above arbitrary ancestors.
 */
export function isActivatable(element: Element): boolean {
    if((readProperty<number>(element, "tabIndex") ?? -1) >= 0) return true;

    if(getTagName(element).toUpperCase() === "LABEL") return true;

    const role: string | null = getAttribute(element, "role");

    return (!!role && ACTIVATABLE_ROLES.includes(role.trim().toLowerCase()))
        || callMethod<boolean>(element, "hasAttribute", "onclick");
}

/**
 * Nearest element, itself included, that a click activates (in the flat tree): the control an element belongs to.
 */
export function getEnclosingControl(element: Element | null): Element | null {
    const cache: Map<unknown, unknown> | null = getSessionCache("enclosingControl");
    const visited: Element[] = [];

    let control: Element | null = null;

    for(let current: Element | null = element; current; current = getParentElement(current)) {
        const known: Element | null | undefined = cache?.get(current) as Element | null | undefined;

        if(known !== undefined) {
            control = known;

            break;
        }

        visited.push(current);

        if(isActivatable(current)) {
            control = current;

            break;
        }
    }

    // Holds for every element passed on the way up
    if(cache) {
        for(const current of visited) {
            cache.set(current, control);
        }
    }

    return control;
}

export function isFixedContainingBlock(style: CSSStyleDeclaration): boolean {
    return FIXED_CONTAINING_BLOCK_STYLES
        .some((entry: [ string, string ]) => {
            const value: string = style.getPropertyValue(entry[0]);

            return !!value && (value !== entry[1]);
        })
        || FIXED_CONTAINING_BLOCK_CONTAINER_TYPE_PATTERN.test(style.getPropertyValue("container-type"))
        || FIXED_CONTAINING_BLOCK_CONTAIN_PATTERN.test(style.contain)
        || FIXED_CONTAINING_BLOCK_WILL_CHANGE_PATTERN.test(style.willChange);
}

/**
 * Whether a style establishes the containing block of a descendant with the given (absolute or fixed) position.
 */
export function isContainingBlock(style: CSSStyleDeclaration, position: string): boolean {
    return ((position !== "fixed") && CONTAINER_POSITION_VALUES.includes(style.position))
        || isFixedContainingBlock(style);
}

export function isFixedToViewport(element: Element, style: CSSStyleDeclaration): boolean {
    if(style.position !== "fixed") return false;

    if(isInTopLayer(element)) return true;

    for(let ancestor: Element | null = getParentElement(element); ancestor; ancestor = getParentElement(ancestor)) {
        if(isFixedContainingBlock(getComputedStyle(ancestor))) return false;

        if(isInTopLayer(ancestor)) break;
    }

    return true;
}

export function propagatesOverflowToViewport(element: Element): boolean {
    const ownerDocument: Document = getOwnerDocument(element);
    const documentElement: Element | undefined = readProperty<Element>(ownerDocument, "documentElement");

    if(element === documentElement) return true;

    return !!documentElement
        && (element === readProperty<Element>(ownerDocument, "body"))
        && (getComputedStyle(documentElement).overflow === "visible");
}

export function getScrollingElement(targetDocument: Document): Element {
    return readProperty<Element | null>(targetDocument, "scrollingElement")
        ?? readProperty<Element>(targetDocument, "documentElement") as Element;
}

export function getViewportSize(targetDocument: Document): [ number, number ] {
    const scroller: Scroller = getViewportScroller(targetDocument);

    return [ scroller.clientWidth, scroller.clientHeight ];
}

function createScroller(element: Element): Scroller {
    return {
        element,
        clientWidth: readProperty<number>(element, "clientWidth") as number,
        clientHeight: readProperty<number>(element, "clientHeight") as number,
        scrollWidth: readProperty<number>(element, "scrollWidth") as number,
        scrollHeight: readProperty<number>(element, "scrollHeight") as number
    };
}

export function getViewportScroller(targetDocument: Document): Scroller {
    return memoize("viewportScroller", targetDocument, () => createScroller(getScrollingElement(targetDocument)));
}

export function isReversible(scroller: Scroller): boolean {
    if(scroller.isReversible === undefined) {
        const style: CSSStyleDeclaration = (scroller as OverflowContainer).style ?? getComputedStyle(scroller.element);

        scroller.isReversible = (style.direction === "rtl")
            || style.flexDirection.includes("reverse")
            || (!!style.writingMode && (style.writingMode !== "horizontal-tb"));
    }

    return scroller.isReversible;
}

function createOverflowContainer(element: Element, style: CSSStyleDeclaration): OverflowContainer | null {
    if(NON_OVERFLOW_DISPLAY_VALUES.includes(style.display)) return null;

    const overflowX: string = style.overflowX;
    const overflowY: string = style.overflowY;
    const isClipX: boolean = CLIP_OVERFLOW_VALUES.includes(overflowX);
    const isClipY: boolean = CLIP_OVERFLOW_VALUES.includes(overflowY);
    const scrollsX: boolean = SCROLL_OVERFLOW_VALUES.includes(overflowX);
    const scrollsY: boolean = SCROLL_OVERFLOW_VALUES.includes(overflowY);

    // Otherwise scrolled as the viewport
    if(!(isClipX || isClipY || scrollsX || scrollsY) || propagatesOverflowToViewport(element)) return null;

    const scroller: Scroller = createScroller(element);

    return {
        ...scroller,
        style,
        isClipX,
        isClipY,
        clipsX: isClipX || ((overflowX === "hidden") && !scroller.clientWidth),
        clipsY: isClipY || ((overflowY === "hidden") && !scroller.clientHeight),
        scrollsX,
        scrollsY,
        isScrollableX: scrollsX && (scroller.scrollWidth > scroller.clientWidth),
        isScrollableY: scrollsY && (scroller.scrollHeight > scroller.clientHeight),
        offsetWidth: readProperty<number>(element, "offsetWidth"),
        offsetHeight: readProperty<number>(element, "offsetHeight"),
        clientLeft: readProperty<number>(element, "clientLeft") as number,
        clientTop: readProperty<number>(element, "clientTop") as number
    };
}

/**
 * Nearest ancestor that takes part in rendering an element: its parent, or what establishes its containing
 * block if absolutely or fixed positioned (ancestors in between neither clip nor scroll it).
 */
function getContainingAncestor(element: Element, style: CSSStyleDeclaration): Element | null {
    let ancestor: Element | null = getParentElement(element);

    if(!CONTAINED_POSITION_VALUES.includes(style.position)) return ancestor;

    for(; ancestor; ancestor = getParentElement(ancestor)) {
        if(isContainingBlock(getComputedStyle(ancestor), style.position)) return ancestor;
    }

    return null;
}

/**
 * Ancestors that clip or scroll an element, which is not itself fixed to the viewport or in the top layer.
 */
export function getOverflowChain(element: Element, style: CSSStyleDeclaration): OverflowChain {
    const cache: Map<unknown, unknown> | null = getSessionCache("overflowChain");
    const containers: OverflowContainer[] = [];
    // Ancestors whose own chains start at an index of this one
    const starts: [ Element, number ][] = [];

    let isViewportFixed: boolean = false;

    for(let current: Element | null = getContainingAncestor(element, style); current;) {
        const knownChain: OverflowChain | undefined = cache?.get(current) as OverflowChain | undefined;

        if(knownChain) {
            containers.push(...knownChain.containers);

            isViewportFixed = knownChain.isViewportFixed;

            break;
        }

        starts.push([ current, containers.length ]);

        const currentStyle: CSSStyleDeclaration = getComputedStyle(current);
        const container: OverflowContainer | null = createOverflowContainer(current, currentStyle);

        if(container) {
            containers.push(container);
        }

        if(isFixedToViewport(current, currentStyle)) {
            isViewportFixed = true;

            break;
        }

        if(isInTopLayer(current)) break;

        current = getContainingAncestor(current, currentStyle);
    }

    if(cache) {
        for(const [ start, index ] of starts) {
            cache.set(start, {
                containers: index ? containers.slice(index) : containers,
                isViewportFixed
            });
        }
    }

    return {
        containers,
        isViewportFixed
    };
}

/**
 * Factors by which the box of a container is drawn larger than laid out (scaling transforms, zoom).
 * Flips and rotations do not show in them.
 */
export function getAxisScale(container: OverflowContainer, rect: DOMRect): [ number, number ] {
    const { offsetWidth, offsetHeight }: OverflowContainer = container;

    return [
        (offsetWidth && (Math.abs(rect.width - offsetWidth) > 1)) ? (rect.width / offsetWidth) : 1,
        (offsetHeight && (Math.abs(rect.height - offsetHeight) > 1)) ? (rect.height / offsetHeight) : 1
    ];
}

/**
 * Padding box of a container as drawn. Where the container is drawn other than laid out (e.g., scaled),
 * its bounding rect instead: a superset, so that nothing is taken for outside by mistake.
 */
export function getPaddingBox(container: OverflowContainer, rect: DOMRect): Box {
    const { offsetWidth, offsetHeight }: OverflowContainer = container;

    if(
        (offsetWidth === undefined)
        || (offsetHeight === undefined)
        || (Math.abs(rect.width - offsetWidth) > 1)
        || (Math.abs(rect.height - offsetHeight) > 1)
    ) return [ rect.left, rect.top, rect.right, rect.bottom ];

    const left: number = rect.left + container.clientLeft;
    const top: number = rect.top + container.clientTop;

    return [ left, top, left + container.clientWidth, top + container.clientHeight ];
}

/**
 * Whether an element or an ancestor is drawn other than laid out (scaled, flipped, rotated, zoomed, ...),
 * such that positions on screen do not translate to scroll positions.
 */
export function hasDistortedGeometry(element: Element): boolean {
    const cache: Map<unknown, unknown> | null = getSessionCache("distortion");
    const visited: Element[] = [];

    let isDistorted: boolean = false;

    for(let current: Element | null = element; current; current = getParentElement(current)) {
        const known: boolean | undefined = cache?.get(current) as boolean | undefined;

        if(known !== undefined) {
            isDistorted = known;

            break;
        }

        visited.push(current);

        if(isDistorting(getComputedStyle(current))) {
            isDistorted = true;

            break;
        }
    }

    // Holds for every element passed on the way up
    if(cache) {
        for(const current of visited) {
            cache.set(current, isDistorted);
        }
    }

    return isDistorted;
}

export function getMapImage(area: Element): Element | null {
    const map: HTMLMapElement | null = area.closest("map");
    const name: string = map?.name || map?.id || "";

    return name
        ? (area.getRootNode() as ParentNode).querySelector(`img[usemap="#${CSS.escape(name)}"]`)
        : null;
}

/**
 * Bounding rect of what an element contains (also across its shadow tree), null if nothing of it is rendered.
 */
export function getContentRect(element: Element): DOMRect | null {
    const range: Range = callMethod<Range>(getOwnerDocument(element), "createRange");

    // Not implemented without layout (e.g., jsdom)
    if(typeof range.getBoundingClientRect !== "function") return null;

    let rect: DOMRect | null = null;

    for(const root of [ element, getShadowRoot(element) ]) {
        if(!root) continue;

        range.selectNodeContents(root);

        const contentRect: DOMRect = range.getBoundingClientRect();

        if(!contentRect.width && !contentRect.height) continue;

        if(!rect) {
            rect = contentRect;

            continue;
        }

        const left: number = Math.min(rect.left, contentRect.left);
        const top: number = Math.min(rect.top, contentRect.top);

        rect = new DOMRect(
            left,
            top,
            Math.max(rect.right, contentRect.right) - left,
            Math.max(rect.bottom, contentRect.bottom) - top
        );
    }

    return rect;
}

/**
 * Bounding rect, also of elements without a box of their own (image map areas, display: contents).
 */
export function getBoundingRect(element: Element, style?: CSSStyleDeclaration): DOMRect {
    if(getTagName(element) === "AREA") return getAreaRect(element as HTMLAreaElement);

    if((style ?? getComputedStyle(element)).display !== "contents") return getRect(element);

    return getContentRect(element) ?? getRect(element);
}

/**
 * Rect in which an element can be hit: its bounding rect, or that of its contents if they overflow
 * a box without area (e.g., a link around floated or positioned contents).
 */
export function getSurfaceRect(element: Element, style?: CSSStyleDeclaration, rect?: DOMRect): DOMRect {
    rect ??= getBoundingRect(element, style);

    if((rect.width >= 1) && (rect.height >= 1)) return rect;

    const contentRect: DOMRect | null = getContentRect(element);

    return (contentRect && (contentRect.width >= 1) && (contentRect.height >= 1)) ? contentRect : rect;
}

/**
 * Element that has a box to scroll to natively: the element, the image of its map, or its first rendered descendant.
 */
export function getBoxTarget(element: Element): Element | null {
    if(getTagName(element) === "AREA") return getMapImage(element);

    const candidates: Element[] = [ element ];

    for(let index: number = 0; (index < candidates.length) && (index < MAX_BOX_TARGET_CANDIDATES); index++) {
        const candidate: Element = candidates[index] as Element;

        if(callMethod<DOMRectList>(candidate, "getClientRects").length) return candidate;

        for(const root of [ getShadowRoot(candidate), candidate ]) {
            if(!root) continue;

            for(
                let child: Element | null | undefined = readProperty<Element | null>(root, "firstElementChild");
                child;
                child = readProperty<Element | null>(child, "nextElementSibling")
            ) {
                candidates.push(child);
            }
        }
    }

    return null;
}