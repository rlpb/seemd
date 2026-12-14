# Draws the SeeMD icon: a blue rounded square with a white "#", as the Windows version had.
import cairocffi as cairo, math, sys
S = 1024
out = sys.argv[1]
surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
c = cairo.Context(surf)
m = S * 0.06; w = S - 2 * m; r = w * 0.235
def rrect(x, y, w, h, r):
    c.new_sub_path()
    c.arc(x + w - r, y + r, r, -math.pi / 2, 0)
    c.arc(x + w - r, y + h - r, r, 0, math.pi / 2)
    c.arc(x + r, y + h - r, r, math.pi / 2, math.pi)
    c.arc(x + r, y + r, r, math.pi, 3 * math.pi / 2)
    c.close_path()
rrect(m, m, w, w, r)
# gradient at 70 degrees, light blue at the top left to deep blue at the bottom right
a = math.radians(70); cx = S / 2; L = w / 2
g = cairo.LinearGradient(cx - math.cos(a) * L, cx - math.sin(a) * L, cx + math.cos(a) * L, cx + math.sin(a) * L)
g.add_color_stop_rgb(0, 90 / 255, 176 / 255, 1)
g.add_color_stop_rgb(1, 10 / 255, 95 / 255, 224 / 255)
c.set_source(g); c.fill_preserve()
c.set_source_rgba(1, 1, 1, 90 / 255); c.set_line_width(S / 128); c.stroke()
# the "#": two slanted uprights and two bars, rounded ends
c.set_source_rgb(1, 1, 1)
c.set_line_cap(cairo.LINE_CAP_ROUND)
t = S * 0.075            # stroke
h = S * 0.44             # height of the uprights
gap = S * 0.17           # distance between the uprights
slant = S * 0.045
top = S / 2 - h / 2; bot = S / 2 + h / 2
c.set_line_width(t)
for dx in (-gap / 2, gap / 2):
    c.move_to(S / 2 + dx + slant, top); c.line_to(S / 2 + dx - slant, bot); c.stroke()
bw = S * 0.40; bgap = S * 0.155
for dy in (-bgap / 2, bgap / 2):
    c.move_to(S / 2 - bw / 2, S / 2 + dy); c.line_to(S / 2 + bw / 2, S / 2 + dy); c.stroke()
surf.write_to_png(out)
