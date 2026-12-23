/**
 * Touch-ups Mermaid's own options don't cover, applied to the rendered (and
 * already sanitised) SVG. The SVG is mounted off-screen for a moment so text
 * and shapes can be measured, then serialised back to a string, so the result
 * is the same for the page, the previewer and the SVG/PNG exports.
 *
 * - Node labels are centred in their box (state labels start at the left edge).
 * - Self-loops become a round loop beside the node instead of a flat hairpin.
 * - Class boxes get rounded corners, and the line between attributes and
 *   methods is dashed. An empty attributes or methods compartment is dropped,
 *   its space shared out above and below the other one.
 */
export function polishSvg(svg: string) {
	const host = document.createElement("div")
	host.style.cssText = "position:fixed;left:-100000px;top:0;visibility:hidden;pointer-events:none"
	host.innerHTML = svg
	document.body.append(host)
	try {
		const root = host.querySelector("svg")
		if (!root) return svg
		for (const node of root.querySelectorAll<SVGGElement>("g.node")) {
			if (node.querySelector(":scope > .members-group")) polishClassBox(node)
			else centreLabel(node)
		}
		for (const path of root.querySelectorAll<SVGPathElement>("path[data-edge][data-points]")) {
			roundSelfLoop(root, path)
		}
		fitViewBox(root)
		return host.innerHTML
	} catch {
		return svg
	} finally {
		host.remove()
	}
}

const SVG_NS = "http://www.w3.org/2000/svg"

function translateOf(el: Element) {
	const match = el.getAttribute("transform")?.match(/translate\(\s*([-\d.e]+)[\s,]+([-\d.e]+)/)
	return match ? { x: Number(match[1]), y: Number(match[2]) } : { x: 0, y: 0 }
}

function setTranslate(el: Element, x: number, y: number) {
	el.setAttribute("transform", `translate(${x}, ${y})`)
}

function centreLabel(node: SVGGElement) {
	const shape = node.firstElementChild
	const label = node.querySelector<SVGGElement>(":scope > g.label")
	const text = label?.querySelector("text")
	if (!(shape instanceof SVGGraphicsElement) || !label || !text) return
	for (const el of [text, ...text.querySelectorAll("tspan.text-outer-tspan")]) {
		el.setAttribute("text-anchor", "middle")
	}
	const box = shape.getBBox()
	const t = text.getBBox()
	if (!t.width) return
	// getBBox ignores the shape's own transform, which is how Mermaid positions
	// diamonds, hexagons, cylinders and other non-rectangular shapes.
	const middle = new DOMPoint(box.x + box.width / 2, box.y + box.height / 2)
	const matrix = shape.transform.baseVal.consolidate()?.matrix
	const centre = matrix ? middle.matrixTransform(matrix) : middle
	setTranslate(label, centre.x - (t.x + t.width / 2), centre.y - (t.y + t.height / 2))
}

function polishClassBox(node: SVGGElement) {
	const outline = node.querySelector<SVGGElement>(":scope > .outer-path")
	const paths = outline?.querySelectorAll("path")
	if (!outline || !paths?.length) return

	// Swap the drawn outline for a rect; the theme rounds `.node rect`.
	const box = outline.getBBox()
	const rect = document.createElementNS(SVG_NS, "rect")
	rect.setAttribute("x", String(box.x))
	rect.setAttribute("y", String(box.y))
	rect.setAttribute("width", String(box.width))
	rect.setAttribute("height", String(box.height))
	rect.setAttribute("fill", paths[0]?.getAttribute("fill") ?? "none")
	const stroked = paths[paths.length - 1]
	rect.setAttribute("stroke", stroked?.getAttribute("stroke") ?? "currentColor")
	const style = stroked?.getAttribute("style")
	if (style) rect.setAttribute("style", style)
	outline.replaceChildren(rect)

	const dividers = node.querySelectorAll<SVGGElement>(":scope > g.divider")
	if (dividers.length < 2) return
	const members = node.querySelector<SVGGElement>(":scope > .members-group")
	const methods = node.querySelector<SVGGElement>(":scope > .methods-group")
	const membersEmpty = !members?.childElementCount
	const methodsEmpty = !methods?.childElementCount
	const second = dividers[1] as SVGGElement

	if (membersEmpty === methodsEmpty) {
		// Both compartments in use: dash the line between them.
		for (const path of second.querySelectorAll("path")) path.style.strokeDasharray = "4 3"
		return
	}

	// One compartment is empty: drop its divider and centre the other below the title.
	second.remove()
	const kept = membersEmpty ? methods : members
	if (!kept) return
	const top = (dividers[0] as SVGGElement).getBBox().y
	const bottom = box.y + box.height
	const k = kept.getBBox()
	const at = translateOf(kept)
	setTranslate(kept, at.x, (top + bottom) / 2 - (k.y + k.height / 2))
}

type Point = { x: number; y: number }

function roundSelfLoop(root: SVGSVGElement, path: SVGPathElement) {
	let points: Point[]
	try {
		points = JSON.parse(atob(path.dataset.points ?? ""))
	} catch {
		return
	}
	const start = points[0]
	const end = points[points.length - 1]
	if (!start || !end || points.length < 3) return
	if (Math.hypot(end.x - start.x, end.y - start.y) > 24) return

	// Which way the loop leaves the node: towards its farthest point, snapped to an axis.
	const far = points.reduce((a, p) =>
		Math.hypot(p.x - start.x, p.y - start.y) > Math.hypot(a.x - start.x, a.y - start.y) ? p : a,
	)
	const dx = far.x - start.x
	const dy = far.y - start.y
	const horizontal = Math.abs(dx) >= Math.abs(dy)
	const out = horizontal ? Math.sign(dx) || -1 : Math.sign(dy) || -1
	const oldReach = Math.abs(horizontal ? dx : dy)

	// Work in (along, across) the outward axis, then map back to x/y.
	const along = (p: Point) => (horizontal ? p.x : p.y)
	const across = (p: Point) => (horizontal ? p.y : p.x)
	const at = (a: number, c: number): Point => (horizontal ? { x: a, y: c } : { x: c, y: a })
	const edge = along(start)
	// Stop short of the border by however far the arrowhead reaches past the line's end.
	const margin = along(end) - edge + out * markerOverhang(root, path)
	const mid = (across(start) + across(end)) / 2
	const side = Math.sign(across(start) - mid) || -1
	const REACH = 32
	// Two curves meeting at the loop's far point. The second one comes back
	// straight at the node, as Mermaid's end point expects, so the arrowhead
	// stops at the border instead of cutting into the box.
	const s = at(edge, mid + side * 9)
	const apex = at(edge + out * REACH, mid)
	const e = at(edge + margin, mid - side * 9)
	const curve = [
		at(edge + out * 10, mid + side * 20),
		at(edge + out * REACH, mid + side * 16),
		apex,
		at(edge + out * REACH, mid - side * 16),
		at(edge + margin + out * 14, mid - side * 9),
		e,
	]
	const f = (p: Point) => `${Math.round(p.x * 100) / 100},${Math.round(p.y * 100) / 100}`
	path.setAttribute(
		"d",
		`M${f(s)} C${curve.slice(0, 3).map(f).join(" ")} C${curve.slice(3).map(f).join(" ")}`,
	)
	path.style.removeProperty("stroke-dasharray")

	// Move the edge's label out by as much as the loop grew, plus a little air.
	const id = path.dataset.id
	const label = id ? root.querySelector(`g.edgeLabel:has(> [data-id="${CSS.escape(id)}"])`) : null
	if (!label) return
	const shift = out * (REACH - oldReach + 6)
	const t = translateOf(label)
	setTranslate(label, horizontal ? t.x + shift : t.x, horizontal ? t.y : t.y + shift)
}

/** How far a path's end marker draws beyond the path's last point. */
function markerOverhang(root: SVGSVGElement, path: SVGPathElement) {
	const id = path.getAttribute("marker-end")?.match(/url\(#([^)]+)\)/)?.[1]
	const marker = id ? root.querySelector<SVGMarkerElement>(`#${CSS.escape(id)}`) : null
	const shape = marker?.querySelector<SVGGraphicsElement>("path, polygon")
	if (!marker || !shape) return 0
	const tip = shape.getBBox()
	const reach = tip.x + tip.width - marker.refX.baseVal.value
	const scale =
		marker.markerUnits.baseVal === SVGMarkerElement.SVG_MARKERUNITS_STROKEWIDTH
			? Number.parseFloat(getComputedStyle(path).strokeWidth) || 1
			: 1
	return Math.max(0, reach * scale)
}

/** Grows the viewBox if a moved loop or label now pokes outside it. */
function fitViewBox(root: SVGSVGElement) {
	const view = root.viewBox.baseVal
	if (!view?.width) return
	let content: DOMRect
	try {
		content = root.getBBox()
	} catch {
		return
	}
	const pad = 8
	const x = Math.min(view.x, content.x - pad)
	const y = Math.min(view.y, content.y - pad)
	const width = Math.max(view.x + view.width, content.x + content.width + pad) - x
	const height = Math.max(view.y + view.height, content.y + content.height + pad) - y
	if (x === view.x && y === view.y && width === view.width && height === view.height) return
	root.setAttribute("viewBox", `${x} ${y} ${width} ${height}`)
	if (root.style.maxWidth) root.style.maxWidth = `${width}px`
}
