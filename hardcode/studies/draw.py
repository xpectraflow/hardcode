from html import escape

from . import require


def drawing(o, name, title, width, height, rectangles, notes=(), holes=()):
    """Orthographic rectangle and bore outlines in model coordinates."""
    xs, ys = [0, width], [0, height]
    for _, x, y, w, h in rectangles:
        xs.extend([x, x + w])
        ys.extend([y, y + h])
    for x, y, r in holes:
        xs.extend([x - r, x + r])
        ys.extend([y - r, y + r])
    scale = min(790 / (max(xs) - min(xs)), 390 / (max(ys) - min(ys)))
    lines = [
        f'<rect x="0" y="0" width="{width}" height="{height}" fill="#edf3fa" stroke="#182852"/>'
    ]
    legend = []
    for i, (label, x, y, w, h) in enumerate(rectangles):
        color = ["#157968", "#bf521c", "#264baa", "#914478"][i % 4]
        lines.append(
            f'<rect x="{x}" y="{y}" width="{w}" height="{h}" fill="{color}" fill-opacity=".22" stroke="{color}"/>'
        )
        legend.append((color, f"{label}   {w:g} x {h:g} at ({x:g}, {y:g})"))
    for x, y, r in holes:
        lines.append(
            f'<circle cx="{x}" cy="{y}" r="{r}" stroke="#192c52" fill="white"/>'
        )
    legend += [("#192c52", str(n)) for n in notes]
    labels = "".join(
        f'<text x="40" y="{510 + i * 23}" fill="{color}">{escape(n)}</text>'
        for i, (color, n) in enumerate(legend)
    )
    o.text(
        name + ".svg",
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 900 {535 + len(legend) * 23}" font-family="sans-serif" font-size="15"><rect width="100%" height="100%" fill="white"/><text x="40" y="36" font-size="21">{escape(title)} | {width:g} x {height:g} mm</text><g transform="translate({40 - min(xs) * scale} {75 - min(ys) * scale}) scale({scale})" stroke-width="{1.7 / scale}">{"".join(lines)}</g>{labels}</svg>',
    )


def plot(o, name, xlabel, ylabel, series, warnings=None):
    xs, ys = zip(*(point for _, points in series for point in points), strict=True)
    require(max(xs) > min(xs), "Expected distinct plot samples")
    ymin = min(0, min(ys))
    ymax = max(0, max(ys))
    span = ymax - ymin or 1
    body = [
        '<rect width="100%" height="100%" fill="white"/>',
        f'<text x="75" y="32" font-size="19">{escape(ylabel)}</text>',
    ]
    for i in range(6):
        x = 75 + i * 140
        y = 395 - i * 64
        body.append(
            f'<path d="M75 {y}H775 M{x} 75V395" stroke="#d9dee7"/><text x="8" y="{y + 4}">{ymin + span * i / 5:.3g}</text><text x="{x - 10}" y="420">{min(xs) + (max(xs) - min(xs)) * i / 5:.4g}</text>'
        )
    for i, (title, points) in enumerate(series):
        color = ["#137b68", "#b6491e", "#204abd", "#883797"][i % 4]
        coords = " ".join(
            f"{75 + 700 * (x - min(xs)) / (max(xs) - min(xs))},{395 - 320 * (y - ymin) / span}"
            for x, y in points
        )
        body.append(
            f'<polyline points="{coords}" fill="none" stroke="{color}" stroke-width="3"/><text x="{80 + i * 185}" y="59" fill="{color}">{escape(title)}</text>'
        )
        if warnings:
            for x, y in points:
                if x in warnings[i]:
                    body.append(
                        f'<circle cx="{75 + 700 * (x - min(xs)) / (max(xs) - min(xs))}" cy="{395 - 320 * (y - ymin) / span}" r="5" fill="#c41236"><title>{escape(title)} joint limit at {x:g} mm</title></circle>'
                    )
    if warnings and any(warnings):
        body.append(
            '<text x="475" y="59" fill="#c41236">Red dots exceed joint limit</text>'
        )
    o.text(
        name + ".svg",
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 835 475" font-family="sans-serif" font-size="14">'
        + "".join(body)
        + f'<text x="340" y="455">{escape(xlabel)}</text></svg>',
    )
