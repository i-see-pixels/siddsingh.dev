"use client"

import { cn } from "@workspace/ui/lib/utils"
import { useEffect, useLayoutEffect, useRef, useState } from "react"

type Section = { id: string; text: string; level: 2 | 3 }

// Space kept above a heading after a jump: the sticky header plus a little air.
const SCROLL_OFFSET = 96
// A brief grace period so moving the pointer from the rail to the panel doesn't close it.
const CLOSE_DELAY = 120

/**
 * A rail of dashes on the right edge, one per h2/h3 inside `#{targetId}`, in the
 * manner of the Codex thread navigator. The dash for the section being read is
 * longer and darker; hovering the rail opens a panel listing the sections, with
 * a highlight that slides between rows, and clicking either jumps there.
 */
export function SectionRail({ targetId }: { targetId: string }) {
	const [sections, setSections] = useState<Section[]>([])
	const [active, setActive] = useState(0)
	const [hovered, setHovered] = useState<number | null>(null)
	const [open, setOpen] = useState(false)
	const closeTimer = useRef<number>(undefined)
	const rows = useRef<(HTMLAnchorElement | null)[]>([])
	const [highlight, setHighlight] = useState({ top: 0, height: 0 })

	// Headings are read from the rendered post, so their ids match the anchors.
	useEffect(() => {
		const root = document.getElementById(targetId)
		if (!root) return
		const found = [...root.querySelectorAll<HTMLElement>("h2[id], h3[id]")]
			.filter((el) => !el.closest(".footnotes"))
			.map((el) => ({
				id: el.id,
				text: el.textContent?.trim() ?? "",
				level: el.tagName === "H3" ? 3 : 2,
			})) as Section[]
		setSections(found)
	}, [targetId])

	// The active section is the last heading that has scrolled past the header.
	useEffect(() => {
		if (sections.length === 0) return
		const elements = sections.map(({ id }) => document.getElementById(id))
		let frame = 0
		const update = () => {
			frame = 0
			let index = 0
			elements.forEach((el, i) => {
				if (el && el.getBoundingClientRect().top <= SCROLL_OFFSET + 8) index = i
			})
			// A short last section can't reach the top, so the page's end selects it.
			const atEnd =
				window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2
			setActive(atEnd ? elements.length - 1 : index)
		}
		const onScroll = () => {
			if (!frame) frame = requestAnimationFrame(update)
		}
		update()
		window.addEventListener("scroll", onScroll, { passive: true })
		window.addEventListener("resize", onScroll)
		return () => {
			cancelAnimationFrame(frame)
			window.removeEventListener("scroll", onScroll)
			window.removeEventListener("resize", onScroll)
		}
	}, [sections])

	// The highlight sits on the hovered row, or the active one when nothing is hovered.
	const target = hovered ?? active
	useLayoutEffect(() => {
		const row = rows.current[target]
		if (row) setHighlight({ top: row.offsetTop, height: row.offsetHeight })
	}, [target, sections])

	// On opening, a long list scrolls so the active row is in view.
	useEffect(() => {
		if (open) rows.current[active]?.scrollIntoView({ block: "nearest" })
	}, [open, active])

	useEffect(() => () => window.clearTimeout(closeTimer.current), [])

	if (sections.length < 2) return null

	const show = () => {
		window.clearTimeout(closeTimer.current)
		setOpen(true)
	}
	const hide = () => {
		window.clearTimeout(closeTimer.current)
		closeTimer.current = window.setTimeout(() => {
			setOpen(false)
			setHovered(null)
		}, CLOSE_DELAY)
	}

	const jump = (index: number) => {
		const section = sections[index]
		const el = section && document.getElementById(section.id)
		if (!el) return
		const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
		window.scrollTo({
			top: el.getBoundingClientRect().top + window.scrollY - SCROLL_OFFSET,
			behavior: reduce ? "auto" : "smooth",
		})
		history.replaceState(null, "", `#${section.id}`)
	}

	return (
		<nav
			aria-label="Sections"
			onPointerEnter={show}
			onPointerLeave={hide}
			onFocus={show}
			onBlur={(event) => {
				if (!event.currentTarget.contains(event.relatedTarget)) hide()
			}}
			onKeyDown={(event) => {
				if (event.key === "Escape") {
					setOpen(false)
					;(document.activeElement as HTMLElement | null)?.blur()
				}
			}}
			className="fixed top-1/2 right-3 z-40 hidden -translate-y-1/2 lg:block"
		>
			{/* The rail: decorative for assistive tech, since the panel holds the links. */}
			<div aria-hidden className="flex flex-col items-end gap-1.5 py-3 pr-1 pl-4">
				{sections.map((section, i) => (
					<button
						key={section.id}
						type="button"
						tabIndex={-1}
						onClick={() => jump(i)}
						onPointerEnter={() => setHovered(i)}
						className="flex h-2 items-center justify-end"
					>
						<span
							className={cn(
								"block h-0.5 rounded-full transition-[width,background-color] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none",
								i === active
									? "w-6 bg-foreground"
									: hovered === i
										? "w-5 bg-muted-foreground"
										: section.level === 2
											? "w-4 bg-muted-foreground/40"
											: "w-2.5 bg-muted-foreground/30",
							)}
						/>
					</button>
				))}
			</div>

			{/* The panel opens leftward from the rail. */}
			<div
				data-open={open || undefined}
				className={cn(
					"absolute top-1/2 right-full w-64 origin-right -translate-y-1/2 rounded-xl border bg-popover p-1 text-popover-foreground shadow-lg",
					"pointer-events-none translate-x-1 scale-[0.97] opacity-0 blur-[2px]",
					"transition-[opacity,scale,translate,filter] duration-150 ease-out",
					"data-open:pointer-events-auto data-open:translate-x-0 data-open:scale-100 data-open:opacity-100 data-open:blur-none data-open:duration-200 data-open:ease-[cubic-bezier(0.23,1,0.32,1)]",
					"motion-reduce:transition-opacity",
				)}
			>
				<ol
					onPointerLeave={() => setHovered(null)}
					className="relative max-h-[60vh] overflow-y-auto overscroll-contain"
				>
					<span
						aria-hidden
						className="absolute inset-x-0 top-0 rounded-lg bg-muted transition-[translate,height] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)] motion-reduce:transition-none"
						style={{
							translate: `0 ${highlight.top}px`,
							height: highlight.height,
						}}
					/>
					{sections.map((section, i) => (
						<li key={section.id} className="relative">
							<a
								ref={(el) => {
									rows.current[i] = el
								}}
								href={`#${section.id}`}
								aria-current={i === active ? "location" : undefined}
								onClick={(event) => {
									event.preventDefault()
									jump(i)
								}}
								onPointerEnter={() => setHovered(i)}
								onFocus={() => setHovered(i)}
								className={cn(
									"block truncate rounded-lg py-1.5 pr-2.5 text-sm/5 transition-[color] duration-150 outline-none",
									section.level === 3 ? "pl-6" : "pl-2.5",
									i === active || hovered === i
										? "text-foreground"
										: "text-muted-foreground",
								)}
							>
								{section.text}
							</a>
						</li>
					))}
				</ol>
			</div>
		</nav>
	)
}
