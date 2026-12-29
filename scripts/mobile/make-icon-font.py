# Makes src/LifeDrop.Mobile/Resources/Fonts/MaterialSymbols-Subset.ttf: only the icons the app uses, from Material Symbols Rounded (Google, Apache License 2.0).
# Needs:  npm pack material-symbols && tar xzf material-symbols-*.tgz ; pip install fonttools brotli
# Run:    python3 scripts/mobile/make-icon-font.py package/material-symbols-rounded.woff2
# The names and their code points are the constants of src/LifeDrop.Mobile/Ui/Icons.cs.
import os
import sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools import subset

NAMES = """
home menu today map inventory_2 more_horiz group person person_add receipt_long payments assignment_return local_shipping warehouse swap_horiz storefront
event_note event_repeat flag monitoring campaign notifications notifications_active account_circle language palette light_mode dark_mode brightness_auto send help rate_review logout sync cloud_off cloud_done cloud_upload
search filter_list add remove close check check_circle error warning info delete edit save share print call chat navigation directions place my_location layers photo_camera image attach_file qr_code_scanner barcode_scanner
chevron_left chevron_right expand_more expand_less arrow_back arrow_forward arrow_upward arrow_downward calendar_month schedule timer play_arrow stop lock lock_open visibility visibility_off key badge
shopping_cart add_shopping_cart medication sell category star science draw description picture_as_pdf refresh hourglass_empty inbox block undo route apartment domain mail mobile battery_alert location_disabled tune format_list_bulleted grid_view trending_up trending_down trending_flat account_balance_wallet credit_card percent support_agent verified verified_user task_alt pending cancel handshake paid receipt package_2 pallet
""".split()

OUT = os.path.join(os.path.dirname(__file__), "../../src/LifeDrop.Mobile/Resources/Fonts/MaterialSymbols-Subset.ttf")

font = TTFont(sys.argv[1])
code = {}
for point, glyph in font.getBestCmap().items():
    code.setdefault(glyph, point)
missing = [name for name in NAMES if name not in code]
if missing:
    sys.exit("not in the font: " + ", ".join(missing))
font = instancer.instantiateVariableFont(font, {"FILL": 0, "wght": 400, "GRAD": 0, "opsz": 24})
options = subset.Options()
options.layout_features = []
options.notdef_outline = True
options.name_IDs = ["*"]
cutter = subset.Subsetter(options)
cutter.populate(unicodes=[code[name] for name in NAMES])
cutter.subset(font)
font.flavor = None
font.save(OUT)
for name in sorted(NAMES):
    print(name, hex(code[name]))
