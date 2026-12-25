"""Demo server: a fake Firefly III API with made-up data, plus the app page.

Lets you try the UI (or develop on it) without a Firefly server.

    python3 dev/mock_server.py            # then open http://127.0.0.1:8765  (password: demo)
    LATENCY=0.15 FAIL_RATE=0.1 python3 dev/mock_server.py   # slow, flaky server: tests retries

Only the endpoints the UI uses are implemented. What you change about transactions is kept until it
stops; most other writes are accepted but not stored. All names and amounts are invented.
"""
import hashlib, io, json, random, re, sys
from datetime import date, timedelta
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlparse, parse_qs

random.seed(7)
TODAY = date.today()
import os
INDEX = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'index.html')
PORT = int(os.environ.get('PORT', 8765))
LATENCY = float(os.environ.get('LATENCY', 0))
FAIL_RATE = float(os.environ.get('FAIL_RATE', 0))   # answer this share of reads with 502, like a busy server (e.g. 0.1)
_flaky = random.Random(int(os.environ.get('FLAKY_SEED', 7)))   # seeded, so a flaky run can be repeated
_refused = {}      # reads refused in a row, by address: the app tries four times, so the fourth always gets through
def refuse(path):
    n = _refused.get(path, 0)
    _refused[path] = n + 1 if n < 3 and _flaky.random() < FAIL_RATE else 0
    return _refused[path] > 0
import time

ACC = []
def acc(id, name, type, bal=0, role=None, **kw):
    a = {'id': str(id), 'type': 'accounts', 'attributes': {'name': name, 'type': type, 'current_balance': str(bal), 'account_role': role,
         'active': True, 'currency_code': 'USD', 'include_net_worth': True, 'notes': '', 'opening_balance': '0', **kw}}
    ACC.append(a); return a

acc(1, 'Everyday Checking', 'asset', 0, 'defaultAsset')   # balances: worked out from the history below
acc(2, 'High-Yield Savings', 'asset', 0, 'savingAsset')
acc(3, 'Rewards Card', 'asset', 0, 'ccAsset', monthly_payment_date='2026-01-03')
acc(4, 'Cashback Card', 'asset', 0, 'ccAsset', monthly_payment_date='2026-01-31')
acc(5, 'Car loan', 'liability', 0, None, liability_type='loan', current_debt='0', interest='5.9', interest_period='yearly')
acc(6, 'Acme Corp', 'revenue')
acc(14, 'Retirement Fund', 'asset', 0, 'savingAsset')   # what savings can spare each January
acc(130, 'Online transfer', 'expense'); acc(131, 'Transfer from Everyday', 'revenue')   # see the pair below
acc(140, 'Old Gym Membership', 'expense'); acc(141, 'Garage sale', 'revenue')   # nothing uses these (for Clean up)
acc(143, 'Maple Street Apartments', 'expense')   # rent, on the 1st
acc(144, 'Island Air', 'expense'); acc(145, 'Seaside Resort', 'expense')   # a trip every summer, paid from savings
acc(146, 'Riverside Motors', 'expense'); acc(147, 'Riverside Auto Finance', 'expense')   # the car (and the loan's interest)
acc(148, 'Savings interest', 'revenue')
# Earlier chapters of the thirty years: two former employers, two former homes, and the big moments
acc(160, 'Northwind Traders', 'revenue'); acc(161, 'Globex', 'revenue'); acc(162, 'Tax office', 'revenue'); acc(163, 'Family gifts', 'revenue')
for _i, _n in enumerate(['Birch Court Flats', 'Elm Grove Rentals', 'Mountain Lodge', 'Two Men Moving', 'Oak & Pine Furniture', 'Circuit City Center', 'Lakeview Gardens', 'Golden Fork Catering', 'Holiday Market']): acc(170 + _i, _n, 'expense')
PAYEES = [  # name, category, budget, typical amount, per-month count
    ('Green Grocer', 'Groceries', 'Food', 64, 5), ('Corner Market', 'Groceries', 'Food', 48, 4), ('SQ *BEAN THERE COFFEE', 'Dining', 'Food', 7, 6),
    ('Burrito Bar', 'Dining', 'Food', 14, 3), ('Taco Stand', 'Dining', 'Food', 22, 2), ('Fuel Stop', 'Gas', None, 42, 3), ('Online Store', 'Shopping', None, 38, 3),
    ('StreamFlix', 'Subscriptions', None, 15.49, 1), ('Tunes Plus', 'Subscriptions', None, 11.99, 1), ('City Power & Light', 'Utilities', None, 96, 1),
    ('Pharmacy Plus', 'Health', None, 23, 1), ('Big Box Store', 'Shopping', None, 55, 1),
    ('Mobile Co', 'Utilities', None, 65, 1), ('FiberNet', 'Utilities', None, 70, 1), ('FitLife Gym', 'Health', None, 45, 1),
    ('Pizza Place', 'Dining', 'Food', 32, 2), ('Home Goods', 'Shopping', None, 140, 0.6),
]
PID = {}
for i, p in enumerate(PAYEES):
    PID[p[0]] = str(100 + i); acc(100 + i, p[0], 'expense')
CATS = sorted({p[1] for p in PAYEES} | {'Salary', 'Travel', 'Rent', 'Gifts', 'Home'}) + ['Hobbies', 'Car', 'Interest']   # Hobbies: unused (for Clean up)
CAT_ID = {c: str(i + 1) for i, c in enumerate(CATS)}
BUDGETS = {'Food': '1', 'Fun': '2'}

# Piggy banks, each over one or more accounts (id: [(account id, amount held there)])
PIGGY_ROWS = [('1', 'Emergency fund', 10000, [('2', 6200)], None), ('2', 'Summer trip', 2400, [('2', 600), ('1', 350)], (TODAY + timedelta(days=200)).isoformat()),
              ('3', 'College fund', 5000, [('1', 3)], None)]
PIGGIES = []
def piggy_json(pid, name, target, links, td, group=''):
    names = {a['id']: a['attributes']['name'] for a in ACC}
    cur = sum(a for _, a in links)
    return {'id': pid, 'attributes': {'name': name, 'target_amount': str(target), 'current_amount': str(cur), 'left_to_save': str(target - cur), 'target_date': td, 'active': True,
            'currency_code': 'USD', 'object_group_title': group,
            'accounts': [{'account_id': a, 'name': names.get(a, ''), 'current_amount': str(c)} for a, c in links]}}
PIGGIES[:] = [piggy_json(*r) for r in PIGGY_ROWS]
# What was put into each of them on the 3rd of every month up to now, the latest first, as Firefly lists its history
PIGGY_ADDS = {'1': [250, 250, 400, 250, 250, 250, 150, 250, 250, 300, 250, 250], '2': [200, 200, 150, 200, 200], '3': [3]}
def piggy_events(pid):
    out = []
    for i, amt in enumerate(PIGGY_ADDS.get(pid, [])):
        y, m = divmod(TODAY.year * 12 + TODAY.month - 1 - i, 12); d = date(y, m + 1, 3)
        if d <= TODAY: out.append({'id': '%s0%d' % (pid, i), 'attributes': {'created_at': d.isoformat(), 'currency_code': 'USD', 'amount': str(amt), 'transaction_journal_id': None}})
    return out
def piggy_save(pid, body):
    # like Firefly: an account can't be asked for more than its balance minus what the other piggy banks hold on it
    cur = next((p for p in PIGGIES if p['id'] == pid), None)
    at = cur['attributes'] if cur else {}
    links = [(str(r['account_id']), float(r['current_amount'])) for r in body['accounts']] if 'accounts' in body else [(a['account_id'], float(a['current_amount'])) for a in at.get('accounts', [])]
    errs = {}
    for k, (aid, amt) in enumerate(links):
        bal = float(next(a['attributes']['current_balance'] for a in ACC if a['id'] == aid))
        other = sum(float(a['current_amount']) for p in PIGGIES if p['id'] != pid for a in p['attributes']['accounts'] if a['account_id'] == aid)
        if amt > bal - other + 0.004: errs['accounts.%d.current_amount' % k] = ['This amount cannot be added to the piggy bank.']
    if errs: raise Invalid(errs)
    g = lambda k, d: body.get(k, at.get(k, d))
    row = piggy_json(pid or str(max([int(p['id']) for p in PIGGIES] + [0]) + 1), g('name', ''), float(g('target_amount', 0)), links, g('target_date', None) or None, g('object_group_title', ''))
    if cur: PIGGIES[PIGGIES.index(cur)] = row
    else: PIGGIES.append(row)
    return {'data': row}

# Bills: three that the payees above charge every month, and a yearly one with no charges yet (due in 18 days)
BILLS = [  # id, name, lowest, highest, repeats, first due date, group, payee
    ('1', 'StreamFlix', 15.49, 15.49, 'monthly', date(2026, 1, 11), 'Subscriptions', 'StreamFlix'),
    ('2', 'Tunes Plus', 11.99, 11.99, 'monthly', date(2026, 1, 12), 'Subscriptions', 'Tunes Plus'),
    ('3', 'City Power & Light', 80, 115, 'monthly', date(2026, 1, 13), 'Home', 'City Power & Light'),
    ('4', 'Car insurance', 540, 540, 'yearly', TODAY + timedelta(days=18) - timedelta(days=365), 'Car', None),
    # an INR bill, paid early in two parts, in Firefly's shape: amounts in the bill's currency, the USD figure in foreign_*
    ('5', 'School Fees', 100000, 100000, 'monthly', TODAY + timedelta(days=7) - timedelta(days=30), 'Family', None),
]
BILL_OF = {b[7]: b for b in BILLS if b[7]}
BILL_X = {}       # edits made through PUT /bills/{id}: fields the tuples above don't hold, and the ones they do
BILL_NEXT = [100]

TX = []
# Every balance is worked out from the history, so it adds up whatever day it is: checking and savings start with
# these amounts, and the cards and the car loan start at nothing
BAL = {'1': 2000, '2': 6000, '3': 0, '4': 0, '5': 0, '14': 0}
# Where the in-store payees are (a few blocks of one town), for the map; three in four purchases there have a place
SPOTS = {'Green Grocer': (40.7290, -73.9890), 'Corner Market': (40.7265, -73.9815), 'SQ *BEAN THERE COFFEE': (40.7308, -73.9973),
         'Burrito Bar': (40.7223, -73.9874), 'Taco Stand': (40.7195, -73.9960), 'Fuel Stop': (40.7410, -73.9780), 'Pharmacy Plus': (40.7340, -73.9900), 'Big Box Store': (40.7480, -73.9860)}
def add_tx(d, typ, amt, desc, src, dst, cat=None, bud=None):
    gid = str(len(TX) + 1)
    if src in BAL: BAL[src] -= amt
    if dst in BAL: BAL[dst] += amt
    s = ACC_BY[src]['attributes']; t = ACC_BY[dst]['attributes']
    bill = BILL_OF.get(t['name']) if typ == 'withdrawal' else None
    spot = SPOTS.get(t['name']) if typ == 'withdrawal' and int(gid) % 4 else None
    TX.append({'id': gid, 'type': 'transactions', 'attributes': {'group_title': None, 'created_at': d.isoformat() + 'T18:00:00-05:00', 'transactions': [{
        'transaction_journal_id': gid, 'type': typ, 'date': d.isoformat() + 'T12:00:00-05:00', 'amount': '%.2f' % amt, 'description': desc,
        'source_id': src, 'source_name': s['name'], 'source_type': s['type'], 'destination_id': dst, 'destination_name': t['name'], 'destination_type': t['type'],
        'category_name': cat, 'category_id': CAT_ID.get(cat), 'budget_id': BUDGETS.get(bud), 'budget_name': bud, 'bill_id': bill and bill[0], 'bill_name': bill and bill[1], 'tags': [], 'notes': '',
        'foreign_amount': None, 'foreign_currency_code': None, 'reconciled': False, 'latitude': spot and spot[0], 'longitude': spot and spot[1]}]}})
ACC_BY = {a['id']: a for a in ACC}

# Thirty years of history, as the online demo has (HISTORY_DAYS=400 makes it about a year), always up to today, in today's
# money: what things cost now, scaled back for inflation, and pay and rent scaled back for each year's raise (in March)
# and lease renewal (in August).
YEARS = 30
def ago(d): return (TODAY - d).days / 365.25
def prices(d): return 1.028 ** -ago(d)
def stepped(d, month, steps):   # how much a yearly step (raise, rent increase) has taken a number since day d: steps[0] is the latest
    f, k = 1, 0
    for y in range(TODAY.year, TODAY.year - YEARS - 2, -1):
        s = date(y, month, 1)
        if d < s <= TODAY: f *= 1 + steps[k]; k += 1
    return f
RAISES = [0.04, 0.03, 0.035, 0.12, 0.03, 0.045, 0.02, 0.03, 0.05, 0.03, 0.03, 0.02, 0.1, 0.01, 0.02, 0.015, 0.025, 0.02, 0.01, 0.03, 0.015, 0.01, 0, 0.09, 0.02, 0.015, 0.02, 0.015, 0.04, 0.02, 0.02, 0.025, 0.02, 0.02]
RENT_UPS = [0.03, 0.045, 0.06, 0.05, 0.02, 0, 0.03, 0.035, 0.04, 0.03, 0.03, 0.08, 0.015, 0.01, 0.02, 0.02, 0.015, 0.015, 0.01, 0.015, 0.07, 0.015, 0.01, 0.01, 0.015, 0.02, 0.02, 0.015, 0.01, 0.02, 0.01, 0.01, 0.01, 0.01]
def pay(d): return round(2850 / stepped(d, 3, RAISES))
def rent(d): return round(2150 / stepped(d, 8, RENT_UPS) / 5) * 5
SUBS = {'StreamFlix': [(5, 9.99), (2.5, 12.99), (1, 15.49)], 'Tunes Plus': [(6, 9.99), (3, 10.99), (1.5, 11.99)]}   # (years ago from, price)
STARTS = {'Online Store': 22, 'FiberNet': 24, 'FitLife Gym': 16, 'Taco Stand': 2.5, 'SQ *BEAN THERE COFFEE': 7}   # opened this many years ago
# More shopping before the holidays, more driving and eating out in summer, bigger power bills in winter and August
def season(cat, m):
    if cat == 'Shopping': return [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1.4, 2.2][m - 1]
    if cat == 'Gas': return 1.25 if 6 <= m <= 8 else 1
    if cat == 'Dining': return 1.15 if 6 <= m <= 8 else 1.3 if m == 12 else 1
    if cat == 'Utilities': return [1.35, 1.3, 1.1, 1, .9, .95, 1.15, 1.25, 1, .9, 1, 1.3][m - 1]
    return 1
# Everyday spending has a rhythm (weekends, the week after each payday, a quiet month end) and creeps up over the last year
WEEKEND = {'Dining', 'Entertainment', 'Shopping', 'Gifts'}; EVERYDAY = WEEKEND | {'Personal care', 'Home', 'Pets'}
def rhythm(cat, d):
    if cat not in EVERYDAY: return 1
    return (1.7 if d.weekday() >= 5 else .8 if cat in WEEKEND else 1) * (1.2 if d.day <= 7 or 15 <= d.day <= 21 else .7 if d.day >= 26 else 1)
def creep_up(cat, d): return 1 + 1.0 * max(0, 1 - ago(d)) if cat in EVERYDAY else 1
def apy(d): a = ago(d); return 1.0 if a > 7 else .5 if a > 5 else 1.2 if a > 3.5 else 4.2   # savings rate, %
# The car: bought a little over four years ago, part cash from savings and a 6-year loan at 5.9%
_cm = TODAY.month - 3
CAR = date(TODAY.year - 4 + _cm // 12, _cm % 12 + 1, 12)
LOAN, RATE = 25000, .059 / 12
PMT = round(LOAN * RATE / (1 - (1 + RATE) ** -72), 2)

# Paychecks on the 1st and 15th and a bonus each March, rent on the 1st, whatever's spare moved to savings on the 16th,
# everyday spending, a trip each summer, and each card paid off: what it owed at the start of the month, on its due
# date (the 3rd and the month's end)
START = d = (TODAY.replace(day=1) - timedelta(days=int(os.environ['HISTORY_DAYS']))).replace(day=1) if os.environ.get('HISTORY_DAYS') else date(TODAY.year - YEARS, TODAY.month, 1)
owed, mood = {}, {}
# A large one-off: from savings when they can take it, else on a card
def big(d, amt, name, dst, cat, bud=None): add_tx(d, 'withdrawal', round(amt, 2), name, '2' if BAL['2'] > amt + 1500 else '3', dst, cat, bud)
def lean(d): return .55 if ago(d) > 10 else 1     # shorter trips when money was tighter
def years_ago(y): return TODAY.year - y
def pay_card(d, id, name):
    if owed.get(id, 0) > 0: add_tx(d, 'transfer', round(owed[id], 2), name + ' payment', '1', id)
while d <= TODAY:
    this_month = (d.year, d.month) == (TODAY.year, TODAY.month)
    p, last = prices(d), (d + timedelta(days=1)).day == 1
    if d.day == 1:
        owed = {'3': -BAL['3'], '4': -BAL['4']}
        mood = {c: random.uniform(.85, 1.2) for c in CATS}    # some months are just pricier than others
    if d.day in (1, 15): add_tx(d, 'deposit', pay(d), *(('NORTHWIND PAYROLL', '160') if ago(d) > 18 else ('GLOBEX PAYROLL', '161') if ago(d) > 8 else ('ACME CORP PAYROLL', '6')), '1', 'Salary')
    if d.month == 3 and d.day == 15: add_tx(d, 'deposit', round(pay(d) * 24 * random.uniform(.04, .09) / 10) * 10, ('NORTHWIND' if ago(d) > 18 else 'GLOBEX' if ago(d) > 8 else 'ACME CORP') + ' BONUS', '160' if ago(d) > 18 else '161' if ago(d) > 8 else '6', '1', 'Salary')
    if d.day == 1: add_tx(d, 'withdrawal', rent(d), *(('Birch Court Flats', '1', '170') if ago(d) > 19 else ('Elm Grove Rentals', '1', '171') if ago(d) > 9 else ('Maple Street Apartments', '1', '143')), 'Rent')
    if d.day == 16:
        spare = (BAL['1'] - 6500 * p) // 50 * 50
        if spare > 0: add_tx(d, 'transfer', spare, 'Monthly savings', '1', '2')
    for i, (name, cat, bud, amt, per) in enumerate(PAYEES):
        if ago(d) > STARTS.get(name, 99): continue
        if cat in ('Subscriptions', 'Utilities'):         # these come on the same day every month
            if d.day == 4 + i:
                sub = SUBS.get(name)
                if sub and ago(d) > sub[0][0]: continue      # not signed up yet
                price = (amt * p * season(cat, d.month) * random.uniform(.85, 1.15) if name == 'City Power & Light' else amt * p if cat == 'Utilities'
                         else 17.99 if name == 'StreamFlix' and (TODAY - d).days < 20 else [v for f, v in sub if ago(d) <= f][-1] if sub else amt)
                add_tx(d, 'withdrawal', round(price, 2), name, '3', PID[name], cat, bud)
            continue
        # Early in the month the days so far get more of it, so this month's charts are never empty (on the 1st, about a week's worth)
        odds = per / 30 * (max(1, 8 / TODAY.day) if this_month else season(cat, d.month)) * rhythm(cat, d)
        for _ in range(int(odds) + (random.random() < odds % 1)):
            mult = 1.0 if this_month else mood[cat] * creep_up(cat, d)
            if cat == 'Dining' and this_month: mult = 1.9          # dining spike this month
            if cat == 'Groceries' and this_month: mult = 0.45     # groceries down
            src = random.choice(['1', '3', '3', '4'])
            add_tx(d, 'withdrawal', round(amt * p * mult * random.uniform(.7, 1.3), 2), name.title() if name.isupper() else name, src, PID[name], cat, bud)
    # A summer trip, from savings, in a different week each year (this year's is still being saved for: see the piggy bank)
    if d.month == 7 and d.day == 8 + (d.year % 4) * 4 and d.year < TODAY.year and d - timedelta(days=30) >= START:
        add_tx(d - timedelta(days=30), 'withdrawal', round(random.uniform(900, 1400) * p * lean(d), 2), 'Island Air', '2', '144', 'Travel')
        add_tx(d, 'withdrawal', round(random.uniform(1800, 3000) * p * lean(d), 2), 'Seaside Resort', '2', '145', 'Travel')
    if d.month == 1 and d.day == 8 and BAL['2'] > 90000 * p: add_tx(d, 'transfer', (BAL['2'] - 80000 * p) // 500 * 500, 'Retirement contribution', '2', '14')
    # Once or twice a year, the other things a life is made of
    y, m, day, u = d.year, d.month, d.day, random.uniform
    if ago(d) > 1.2:     # not in the last year, so the recent months stay comparable
        if m == 2 and day == 13 + (y % 3) * 3: big(d, u(350, 800) * p * lean(d), 'Island Air', '144', 'Travel'); big(d, u(400, 900) * p * lean(d), 'Mountain Lodge', '172', 'Travel')
        if m == 4 and day == 9: add_tx(d, 'deposit', round(u(700, 2400) * p, 2), 'Tax refund', '162', '1', 'Salary')
        if m == 12 and day == 12: add_tx(d, 'withdrawal', round(u(250, 600) * p, 2), 'Holiday Market', '4', '178', 'Gifts')
        if m == 12 and day == 26: add_tx(d, 'deposit', round(u(100, 400) * p, 2), 'Holiday money from family', '163', '1', 'Gifts')
        if m == 9 and day == 22 and y % 3 == 0: big(d, u(600, 1100) * p, 'Circuit City Center', '175', 'Shopping', 'Shopping')     # a new phone
        if m == 11 and day == 27 and y % 5 == 1: big(d, u(900, 1900) * p, 'Circuit City Center', '175', 'Shopping', 'Shopping')     # a new computer
    # Moving house: the movers and new furniture
    if m == 8 and day == 2 and y in (years_ago(19), years_ago(9)): big(d, 900 * p, 'Two Men Moving', '173', 'Home'); big(d + timedelta(days=1), u(1500, 3200) * p, 'Oak & Pine Furniture', '174', 'Home')
    # A wedding, and the honeymoon
    if y == years_ago(14) and m == 5:
        if day == 7: big(d, 6500 * p, 'Lakeview Gardens', '176', 'Gifts')
        if day == 9: big(d, 3800 * p, 'Golden Fork Catering', '177', 'Dining')
        if day == 11: add_tx(d, 'deposit', round(5200 * p, 2), 'Wedding gifts', '163', '2', 'Gifts')
        if day == 18: big(d, 3400 * p, 'Seaside Resort', '145', 'Travel')
    # The earlier cars, paid for outright
    if m == 4 and day == 19 and y in (years_ago(27), years_ago(20), years_ago(12)): big(d, (4500 if y == years_ago(27) else 9000 if y == years_ago(20) else 14000) * p, 'Riverside Motors', '146', 'Car')
    if d == CAR:
        add_tx(d, 'withdrawal', 6000, 'Riverside Motors (down payment)', '2', '146', 'Car')
        add_tx(d, 'withdrawal', LOAN, 'Riverside Motors', '5', '146', 'Car')
    if d > CAR + timedelta(days=20) and d.day == 20 and BAL['5'] < 0:   # the loan: a month's interest, then the payment
        due = -BAL['5']
        add_tx(d, 'withdrawal', round(due * RATE, 2), 'Car loan interest', '5', '147', 'Car')
        add_tx(d, 'transfer', round(min(PMT, due * (1 + RATE)), 2), 'Car loan payment', '1', '5')
    if d.day == 3: pay_card(d, '3', 'Rewards Card')
    if last: pay_card(d, '4', 'Cashback Card')
    if last and d < TODAY: add_tx(d, 'deposit', round(BAL['2'] * apy(d) / 1200, 2), 'Interest', '148', '2', 'Interest')
    d += timedelta(days=1)
add_tx(TODAY - timedelta(days=min(9, TODAY.day - 1)), 'withdrawal', 312.40, 'Airline tickets', '3', PID['Online Store'], 'Travel')
# One move to savings that came in from two banks' imports as an expense and an income (Review -> Transfers to match)
add_tx(TODAY - timedelta(days=5), 'withdrawal', 250, 'Online transfer to savings', '1', '130')
add_tx(TODAY - timedelta(days=4), 'deposit', 250, 'Transfer from Everyday Checking', '131', '2')
for id, v in BAL.items(): ACC_BY[id]['attributes']['current_balance'] = '%.2f' % v
ACC_BY['5']['attributes']['current_debt'] = '%.2f' % -BAL['5']
# newest first. Replaced in one step: sorting a list in place leaves it looking empty to other request threads
def by_date(): TX[:] = sorted(TX, key=lambda g: g['attributes']['transactions'][0]['date'][:10], reverse=True)
by_date()

def jd(g): return g['attributes']['transactions'][0]
def in_range(g, q):
    dd = jd(g)['date'][:10]
    return (not q.get('start') or dd >= q['start']) and (not q.get('end') or dd <= q['end'])

def page(items, q):
    lim = int(q.get('limit', 50)); p = int(q.get('page', 1))
    tot = len(items); pages = max(1, -(-tot // lim))
    return {'data': items[(p - 1) * lim: p * lim], 'meta': {'pagination': {'total': tot, 'count': min(lim, tot), 'per_page': lim, 'current_page': p, 'total_pages': pages}}}

def expense_by_cat(q, nocat=False):
    sums = {}
    for g in TX:
        t = jd(g)
        if t['type'] != 'withdrawal' or not in_range(g, q): continue
        c = t['category_name']
        if nocat != (c is None): continue
        sums[c] = sums.get(c, 0) + float(t['amount'])
    if nocat: return [{'difference': '-%.2f' % v, 'difference_float': -v, 'currency_code': 'USD'} for v in sums.values()]
    return [{'id': CAT_ID[c], 'name': c, 'difference': '-%.2f' % v, 'difference_float': -v, 'currency_code': 'USD'} for c, v in sums.items()]

def total(q, typ):
    v = sum(float(jd(g)['amount']) for g in TX if jd(g)['type'] == typ and in_range(g, q))
    return [{'difference': '%.2f' % v, 'difference_float': v, 'currency_code': 'USD'}]

# One part of a transaction with what a request says about it on top. New payees and categories are made as they're named, like in Firefly.
def saved(old, s, jid):
    t = {'foreign_amount': None, 'foreign_currency_code': None, 'reconciled': False, 'latitude': None, 'longitude': None, 'tags': [], 'notes': '', 'bill_id': None, 'bill_name': None, **old, **s, 'transaction_journal_id': jid}
    for k, kind in (('source', 'revenue'), ('destination', 'expense')):
        if k + '_id' not in s and k + '_name' not in s: continue
        name = s.get(k + '_name'); a = ACC_BY.get(s.get(k + '_id')) or next((a for a in ACC if a['attributes']['name'] == name and a['attributes']['type'] == kind), None)
        if not a and name:
            a = acc(max(int(x['id']) for x in ACC) + 1, name, kind); ACC_BY[a['id']] = a
        t[k + '_id'] = a and a['id']; t[k + '_name'] = a['attributes']['name'] if a else 'Cash'; t[k + '_type'] = a['attributes']['type'] if a else kind
    cat = t['category_name'] = t.get('category_name') or None
    if cat and cat not in CAT_ID: CATS.append(cat); CAT_ID[cat] = str(max(map(int, CAT_ID.values())) + 1)
    bud = t.get('budget_id'); t['budget_id'] = str(bud) if bud and str(bud) != '0' else None
    t['category_id'] = CAT_ID.get(cat); t['budget_name'] = next((n for n, b in BUDGETS.items() if b == t['budget_id']), None)
    return t

# An account as it stood at the end of a past day: today's balance minus everything that moved it since
def balance_on(a, day):
    t = a['attributes']
    if t['type'] not in ('asset', 'liability'): return a
    moved = 0.0
    for g in TX:
        j = jd(g)
        if j['date'][:10] <= day: break      # newest first, so stop at the day
        if j['destination_id'] == a['id']: moved += float(j['amount'])
        if j['source_id'] == a['id']: moved -= float(j['amount'])
    return {**a, 'attributes': {**t, 'current_balance': '%.2f' % (float(t['current_balance']) - moved)}}

# The days a bill is due from start to end (ISO dates)
def bill_due(b, start, end):
    first, out, y, m = b[5], [], b[5].year, b[5].month
    while True:
        last = (date(y + m // 12, m % 12 + 1, 1) - timedelta(days=1)).day
        d = date(y, m, min(first.day, last)).isoformat()
        if d > end: return out
        if d >= start: out.append(d)
        m += 1 if b[4] == 'monthly' else 12
        y, m = y + (m - 1) // 12, (m - 1) % 12 + 1
# A bill as Firefly answers it, for a date range: the days it's due in that range, and the charges that paid it
def bill_json(b, q):
    bid, name, lo, hi, freq, first, grp, payee = b
    x = BILL_X.get(bid, {})
    ranged = bool(q.get('start') and q.get('end'))
    paid = [{'transaction_group_id': g['id'], 'transaction_journal_id': g['id'], 'date': jd(g)['date']} for g in TX if ranged and jd(g)['bill_id'] == bid and in_range(g, q)]
    if bid == '5':
        day = lambda n: (TODAY - timedelta(days=n)).isoformat() + 'T12:00:00+00:00'
        paid = [{'transaction_group_id': 'inr1', 'transaction_journal_id': 'inr1', 'date': day(3), 'amount': '40000.00', 'currency_code': 'INR'},
                {'transaction_group_id': 'inr2', 'transaction_journal_id': 'inr2', 'date': day(2), 'amount': '60000.00', 'currency_code': 'INR', 'foreign_amount': '630.00', 'foreign_currency_code': 'USD'}] if ranged else []
    nxt = bill_due(b, TODAY.isoformat(), (TODAY + timedelta(days=400)).isoformat())
    at = {'name': name, 'amount_min': '%.2f' % lo, 'amount_max': '%.2f' % hi, 'date': first.isoformat(), 'repeat_freq': freq, 'skip': 0,
          'active': True, 'object_group_title': grp, 'currency_code': 'INR' if bid == '5' else 'USD', 'notes': '', 'end_date': None, 'extension_date': None, 'next_expected_match': nxt[0] if nxt else None,
          'pay_dates': bill_due(b, q['start'], q['end']) if ranged else [], 'paid_dates': paid}
    at.update(x)
    return {'id': bid, 'attributes': at}

PREFS = {}       # Firefly user preferences (Money keeps its synced settings in one), kept until the server stops
class NotFound(Exception): pass
class Invalid(Exception): pass           # a 422 with Firefly's own wording, to show what the app does with a refusal
def bill_check(b, cleared=()):
    try:
        if float(b['amount_min']) > float(b['amount_max']): return {'amount_max': ['The maximum amount cannot be less than the minimum amount.']}
        if b.get('currency_code') not in (None, 'USD', 'INR', 'EUR'): return {'currency_code': ['The selected currency is invalid.']}
        # like Firefly: end_date / extension_date, when sent, must be a real date after the first due date (null or '' is "not a valid date")
        errs = {}
        for k, label in (('end_date', 'end date'), ('extension_date', 'extension date')):
            if k not in b: continue
            if cleared and k in cleared and b[k] is None: continue
            try: d = date.fromisoformat(str(b[k])[:10]) if b[k] else None
            except ValueError: d = None
            if d is None: errs[k] = ['The %s is not a valid date.' % label, 'The %s must be a date after date.' % label, 'The %s must be a date after 1970-01-02.' % label, 'The %s must be a date before 2038-01-17.' % label]
            elif str(b.get('date', ''))[:10] and d <= date.fromisoformat(str(b['date'])[:10]): errs[k] = ['The %s must be a date after date.' % label]
        if errs: return errs
    except (KeyError, ValueError): return {'amount_min': ['The amount min field is required.']}
def bill_extra(b):
    out = {k: b[k] for k in ('skip', 'active', 'notes', 'end_date', 'extension_date', 'currency_code') if k in b}
    return out

def handle(path, q, method, body=None):
    body = body or {}
    m = re.match(r'/(accounts|categories|budgets)/(\d+)$', path)
    if m and method == 'DELETE':       # Clean up
        kind, i = m.groups()
        if kind == 'accounts': ACC[:] = [a for a in ACC if a['id'] != i]; ACC_BY.pop(i, None)
        if kind == 'categories': CATS[:] = [c for c in CATS if CAT_ID[c] != i]
        if kind == 'budgets': [BUDGETS.pop(n) for n, b in list(BUDGETS.items()) if b == i]
        return None
    if path == '/about': return {'data': {'version': '6.2.0'}}
    if path == '/accounts':
        kind = 'liability' if q.get('type') == 'liabilities' else q.get('type')
        lst = ACC if kind in (None, '', 'all') else [a for a in ACC if a['attributes']['type'] == kind]
        return page([balance_on(a, q['date']) for a in lst] if q.get('date') else lst, q)
    m = re.match(r'/preferences/([\w.-]+)$', path)
    if m:
        if method in ('PUT', 'POST'): PREFS[m.group(1)] = body.get('data')
        if m.group(1) not in PREFS: raise NotFound()
        return {'data': {'id': '1', 'attributes': {'name': m.group(1), 'data': PREFS[m.group(1)]}}}
    if path == '/preferences' and method == 'POST':
        PREFS[body.get('name')] = body.get('data'); return {'data': {'id': '1', 'attributes': {'name': body.get('name'), 'data': body.get('data')}}}
    m = re.match(r'/accounts/(\d+)/transactions$', path)
    if m:
        aid = m.group(1)
        return page([g for g in TX if aid in (jd(g)['source_id'], jd(g)['destination_id']) and in_range(g, q)], q)
    m = re.match(r'/accounts/(\d+)$', path)
    if m: return {'data': ACC_BY[m.group(1)]}
    if path == '/categories': return page([{'id': CAT_ID[c], 'attributes': {'name': c}} for c in CATS], q)
    if path == '/budgets':
        out = []
        for name, bid in BUDGETS.items():
            spent = sum(float(jd(g)['amount']) for g in TX if jd(g)['budget_id'] == bid and in_range(g, q)) if q.get('start') else 0
            out.append({'id': bid, 'attributes': {'name': name, 'active': True, 'spent': [{'sum': '-%.2f' % spent, 'currency_code': 'USD'}]}})
        return page(out, q)
    if path == '/budget-limits': return page([{'id': '1', 'attributes': {'budget_id': '1', 'amount': '900'}}, {'id': '2', 'attributes': {'budget_id': '2', 'amount': '200'}}], q)
    if path == '/piggy-banks' and method == 'POST': return piggy_save('', body)
    m = re.match(r'/piggy-banks/(\d+)$', path)
    if m and method == 'PUT': return piggy_save(m.group(1), body)
    if m and method == 'DELETE': PIGGIES[:] = [p for p in PIGGIES if p['id'] != m.group(1)]; return None
    m = re.match(r'/piggy-banks/(\d+)/events$', path)
    if m: return page(piggy_events(m.group(1)), q)
    if path == '/piggy-banks': return page(PIGGIES, q)
    if path == '/bills' and method == 'POST':
        bad = bill_check(body)
        if bad: raise Invalid(bad)
        BILL_NEXT[0] += 1; bid = str(BILL_NEXT[0])
        BILLS.append((bid, body['name'], float(body['amount_min']), float(body['amount_max']), body['repeat_freq'], date.fromisoformat(body['date'][:10]), body.get('object_group_title') or None, None))
        BILL_X[bid] = bill_extra(body); return {'data': bill_json(BILLS[-1], q)}
    m = re.match(r'/bills/(\d+)$', path)
    if m and method in ('PUT', 'DELETE', 'GET'):
        i = next((k for k, b in enumerate(BILLS) if b[0] == m.group(1)), None)
        if i is None: raise NotFound()
        if method == 'DELETE': BILLS.pop(i); return None
        if method == 'PUT':
            cur = BILLS[i]; merged = {'name': cur[1], 'amount_min': cur[2], 'amount_max': cur[3], 'repeat_freq': cur[4], 'date': cur[5].isoformat(), 'object_group_title': cur[6], **body}
            bad = bill_check(merged, [k for k in ('end_date', 'extension_date') if BILL_X.get(cur[0], {}).get(k)])
            if bad: raise Invalid(bad)
            BILLS[i] = (cur[0], merged['name'], float(merged['amount_min']), float(merged['amount_max']), merged['repeat_freq'], date.fromisoformat(str(merged['date'])[:10]), merged.get('object_group_title') or None, cur[7])
            BILL_X[cur[0]] = {**BILL_X.get(cur[0], {}), **bill_extra(body)}
        return {'data': bill_json(BILLS[i], q)}
    if path == '/bills': return page([bill_json(b, q) for b in BILLS], q)
    m = re.match(r'/bills/(\d+)/transactions$', path)
    if m: return page([g for g in TX if jd(g)['bill_id'] == m.group(1) and in_range(g, q)], q)
    if path in ('/tags', '/recurrences', '/rule-groups', '/rules', '/link-types', '/webhooks', '/available-budgets'): return page([], q)
    if path == '/currencies': return page([{'id': '1', 'attributes': {'code': 'USD', 'name': 'US Dollar', 'symbol': '$', 'enabled': True, 'primary': True}}, {'id': '2', 'attributes': {'code': 'INR', 'name': 'Indian Rupee', 'symbol': '₹', 'enabled': True, 'primary': False}}], q)
    if path == '/summary/basic': return {'net-worth-in-USD': {'monetary_value': '%.2f' % sum(float(a['attributes']['current_balance']) for a in ACC if a['attributes']['type'] in ('asset', 'liability'))}}
    if path == '/insight/expense/category': return expense_by_cat(q)
    if path == '/insight/expense/no-category': return expense_by_cat(q, True)
    if path == '/insight/expense/total': return total(q, 'withdrawal')
    if path == '/insight/income/total': return total(q, 'deposit')
    if path == '/insight/income/revenue':
        sums = {}
        for g in TX:
            t = jd(g)
            if t['type'] == 'deposit' and in_range(g, q): sums[t['source_id']] = sums.get(t['source_id'], 0) + float(t['amount'])
        return [{'id': i, 'name': ACC_BY[i]['attributes']['name'], 'difference': '%.2f' % v, 'difference_float': v, 'currency_code': 'USD'} for i, v in sums.items()]
    if path == '/insight/expense/expense':
        sums = {}
        for g in TX:
            t = jd(g)
            if t['type'] == 'withdrawal' and in_range(g, q): sums[t['destination_id']] = sums.get(t['destination_id'], 0) + float(t['amount'])
        return [{'id': i, 'name': ACC_BY[i]['attributes']['name'], 'difference': '-%.2f' % v, 'difference_float': -v, 'currency_code': 'USD'} for i, v in sums.items()]
    if path.startswith('/insight/'): return []
    if path == '/attachments' and method == 'POST': return {'data': {'id': '1', 'type': 'attachments', 'attributes': body}}
    if re.match(r'/attachments/\d+/upload$', path): return None
    if path == '/transactions' and method == 'POST':
        gid = str(max(int(g['id']) for g in TX) + 1)
        g = {'id': gid, 'type': 'transactions', 'attributes': {'group_title': body.get('group_title'), 'created_at': date.today().isoformat() + 'T12:00:00Z',
             'transactions': [saved({}, s, gid + ('-%d' % i if i else '')) for i, s in enumerate(body.get('transactions', []))]}}
        TX.insert(0, g); by_date()
        return {'data': g}
    if path == '/transactions':
        typ = q.get('type', 'all')
        return page([g for g in TX if in_range(g, q) and (typ in ('all', 'default') or jd(g)['type'] == typ)], q)
    m = re.match(r'/transactions/(\d+)$', path)
    if m:
        g = next((g for g in TX if g['id'] == m.group(1)), None)
        if method == 'DELETE':
            TX[:] = [x for x in TX if x is not g]; return None
        if g is None: raise NotFound()
        if method == 'PUT':           # like in Firefly, a part that isn't mentioned is taken out
            was = {t['transaction_journal_id']: t for t in g['attributes']['transactions']}
            g['attributes']['transactions'] = [saved(was.get(str(s.get('transaction_journal_id')), {}), s, str(s['transaction_journal_id']) if str(s.get('transaction_journal_id')) in was else '%s-%d' % (g['id'], len(was) + i))
                                               for i, s in enumerate(body.get('transactions') or list(was.values()))]
            if 'group_title' in body: g['attributes']['group_title'] = body['group_title'] or None
            by_date()
        return {'data': g}
    if path == '/search/transactions':
        s = q.get('query', '').lower(); op = dict(re.findall(r'(?:^|(?<= ))(-?[a-z_]+):(\S+)', s))
        text = next((w for w in s.split() if not re.match(r'-?[a-z_]+:', w)), '')
        def hit(g):
            t = jd(g); v = float(t['amount']); d = t['date'][:10]
            return (text in t['description'].lower() and v > float(op.get('more', -1)) and v < float(op.get('less', 1e12)) and v == float(op.get('amount', v))
                    and t['type'] == op.get('transaction_type', t['type']) and t['type'] != op.get('-transaction_type') and not (op.get('has_no_category') == 'true' and t['category_name'])
                    and op.get('date_after', d) <= d <= op.get('date_before', d) and g['attributes']['created_at'][:10] >= op.get('created_at_after', ''))
        return page([g for g in TX if hit(g)], q)
    m = re.match(r'/(budgets|categories)/(\d+)/transactions$', path)
    if m:
        key = 'budget_id' if m.group(1) == 'budgets' else 'category_id'
        return page([g for g in TX if jd(g)[key] == m.group(2) and in_range(g, q)], q)
    return page([], q)

# The page's security headers (Content-Security-Policy and friends), taken from the nginx config so both stay the same
_conf = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'default.conf.template')).read()
PAGE_HEADERS = re.findall(r'add_header ([\w-]+) "(.*?)";', re.search(r'location / \{(.*?)\n    \}', _conf, re.S).group(1))
PAGE_HEADERS = [(k, v) for k, v in PAGE_HEADERS if k != 'Cache-Control']

class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    # Stands in for gateway/relay.ts (logos, map pictures, places, weather, rates): signed in only, like the real one
    def _relay(self, u):
        if u.path in ('/api/logo/streamflix.com', '/api/logo/tunesplus.com'):   # stands in for nginx's logo proxy; other payees have none
            c = '#e50914' if 'stream' in u.path else '#1db954'
            body = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="%s"/><path d="M11 8v16l13-8z" fill="#fff"/></svg>' % c).encode()
            self.send_response(200); self.send_header('Content-Type', 'image/svg+xml'); self.end_headers(); self.wfile.write(body)
        elif re.match(r'^/api/tile/\d+/\d+/\d+\.png$', u.path):   # stands in for nginx's map pictures: a plain grid square
            body = b'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#ecebe4"/><path d="M0 .5H256M.5 0V256M0 128H256M128 0V256" stroke="#d6d4ca"/></svg>'
            self.send_response(200); self.send_header('Content-Type', 'image/svg+xml'); self.end_headers(); self.wfile.write(body)
        elif u.path == '/api/geo':   # stands in for nginx's place search (Settings > Interstellar)
            q = (parse_qs(u.query).get('q') or [''])[0].lower()
            places = [{'name': 'Wellington', 'admin1': 'Wellington', 'country': 'New Zealand', 'latitude': -41.28664, 'longitude': 174.77557}, {'name': 'Quito', 'admin1': 'Pichincha', 'country': 'Ecuador', 'latitude': -0.22985, 'longitude': -78.52495},
                          {'name': 'London', 'admin1': 'England', 'country': 'United Kingdom', 'latitude': 51.50853, 'longitude': -0.12574}, {'name': 'Tromsø', 'admin1': 'Troms', 'country': 'Norway', 'latitude': 69.6496, 'longitude': 18.95508}]
            body = json.dumps({'results': [x for x in places if q and x['name'].lower().startswith(q[:3])]}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)
        elif u.path.startswith('/api/wx/'):   # stands in for nginx's weather relay
            body = json.dumps({'current': {'weather_code': 61}}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)
        elif re.match(r'^/api/fx/[ab]/USD(/[A-Z,]+)?$', u.path):   # stands in for nginx's exchange-rate proxy (core/fx.ts)
            body = json.dumps({'base': 'USD', 'date': '2026-01-02', 'rates': {'INR': 83.9, 'EUR': 0.92, 'JPY': 150.25}}).encode()
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(body)
        elif not re.match(r'^/api/(logo|tile|osm|wx|geo|fx)(/|$)', u.path): return False
        else: self.send_response(404); self.end_headers()
        return True
    def _go(self, method):
        u = urlparse(self.path); q = {k: v[0] for k, v in parse_qs(u.query).items()}
        if not u.path.startswith('/api/'):
            if u.path in ('/', '/index.html'):
                body = open(INDEX, 'rb').read().replace(b'${MONEY_VERSION}', os.environ.get('MONEY_VERSION', 'demo').encode())
                self.send_response(200); self.send_header('Content-Type', 'text/html')
                for k, v in PAGE_HEADERS: self.send_header(k, v)
                self.send_header('ETag', '"%s"' % hashlib.md5(body).hexdigest()); self.end_headers(); self.wfile.write(body)
            elif u.path == '/sw.js':          # the service worker, taken from the nginx config so both stay the same
                conf = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'app', 'default.conf.template')).read()
                body = re.search(r"location = /sw\.js \{.*?return 200 '(.*?)'; \}", conf).group(1).encode()
                self.send_response(200); self.send_header('Content-Type', 'application/javascript'); self.end_headers(); self.wfile.write(body)
            elif u.path.startswith('/assets/'):   # the app's stylesheet and scripts
                root = os.path.realpath(os.path.join(os.path.dirname(os.path.abspath(INDEX)), 'assets'))
                f = os.path.realpath(os.path.join(root, u.path[len('/assets/'):]))
                if not f.startswith(root + os.sep) or not os.path.isfile(f): self.send_response(404); self.end_headers(); return
                ctype = {'.css': 'text/css', '.js': 'application/javascript', '.map': 'application/json'}.get(os.path.splitext(f)[1], 'application/octet-stream')
                body = open(f, 'rb').read(); self.send_response(200); self.send_header('Content-Type', ctype); self.end_headers(); self.wfile.write(body)
            else: self.send_response(404); self.end_headers()
            return
        if u.path == '/api/money-alive':       # Money's own "I'm here" (default.conf.template): no Firefly, no sign-in
            self.send_response(204); self.send_header('X-Money-Server', '1'); self.send_header('Cache-Control', 'no-store'); self.end_headers(); return
        if LATENCY: time.sleep(LATENCY)        # simulate a real Firefly server (set LATENCY=0.15)
        if FAIL_RATE and method == 'GET' and refuse(self.path):
            self.send_response(502); self.send_header('Content-Type', 'text/html'); self.end_headers(); self.wfile.write(b'<html><body>502 Bad Gateway</body></html>'); return
        if u.path == '/api/money-session':     # stands in for app/session.js: the password is "demo"
            raw = self.rfile.read(int(self.headers.get('Content-Length', 0)))
            try: ok = method == 'POST' and json.loads(raw or b'{}').get('password') == 'demo'
            except (ValueError, AttributeError): ok = False
            if method == 'POST' and not ok:
                self.send_response(401); self.send_header('X-Dash-Auth', 'required'); self.end_headers(); return
            self.send_response(204)
            self.send_header('Set-Cookie', 'money_session=%s; Path=/api/; HttpOnly; SameSite=Strict' % ('demo' if ok else '') + ('' if ok else '; Max-Age=0'))
            self.end_headers(); return
        # MOCK_TOKEN=<t>: behave like Firefly behind the Node gateway, which signs in itself and sends this bearer token
        behind_gateway = bool(os.environ.get('MOCK_TOKEN')) and self.headers.get('Authorization') == 'Bearer ' + os.environ['MOCK_TOKEN']
        if not behind_gateway:
            if 'money_session=demo' not in (self.headers.get('Cookie') or ''):
                self.send_response(401); self.send_header('X-Dash-Auth', 'required'); self.end_headers(); return
            if self._relay(u): return      # (an <img> can't send the header below)
            if not self.headers.get('X-Money'): self.send_response(403); self.end_headers(); return
        if u.path == '/api/money-about':       # what the gateway tells only someone signed in: no Firefly to open here
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b'{"firefly":"","shortPassword":false}'); return
        if u.path == '/api/money-ingest':      # stands in for app/ingest.js: the key Settings → Apple Pay shows
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b'{"key":"demo-key"}'); return
        if u.path in ('/api/money-devices', '/api/money-problems'):      # stand in for gateway/devices.ts and gateway/log.ts
            self.rfile.read(int(self.headers.get('Content-Length', 0)))
            now = int(time.time())
            out = {'saved': True} if method == 'DELETE' else {'devices': [{'id': 'a', 'name': 'Chrome on Mac', 'first': now - 900, 'seen': now, 'current': True}, {'id': 'b', 'name': 'Safari on iPhone', 'first': now - 9000, 'seen': now - 600, 'current': False}]} if u.path.endswith('devices') else {'since': now * 1000, 'problems': [], 'slow': []}
            self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(json.dumps(out).encode()); return
        if u.path == '/api/money-filing':      # the older nginx image has no such thing: the app files by itself then (features/filing.ts)
            self.rfile.read(int(self.headers.get('Content-Length', 0))); self.send_response(404); self.end_headers(); return
        if u.path == '/api/money-pages':       # stands in for app/pages.js: which pages are used most
            self.rfile.read(int(self.headers.get('Content-Length', 0)))
            if method == 'GET':
                self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b'{"top":[{"p":"budgets","n":3},{"p":"bills","n":2}]}'); return
            self.send_response(204); self.end_headers(); return
        body = {}
        if method in ('POST', 'PUT'):
            raw = self.rfile.read(int(self.headers.get('Content-Length', 0)))
            try: body = json.loads(raw or b'{}')
            except ValueError: pass
        try: out = handle(u.path[len('/api/v1'):], q, method, body if isinstance(body, dict) else {})
        except Invalid as e:
            self.send_response(422); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(json.dumps({'message': 'The given data was invalid.', 'errors': e.args[0]}).encode()); return
        except NotFound:
            self.send_response(404); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b'{"message":"Resource not found"}'); return
        if out is None: self.send_response(204); self.end_headers(); return
        b = json.dumps(out).encode(); self.send_response(200); self.send_header('Content-Type', 'application/json'); self.end_headers(); self.wfile.write(b)
    def do_GET(self): self._go('GET')
    def do_HEAD(self):                         # the app's connection ping (features/ffstatus.ts): a GET without the body
        real, self.wfile = self.wfile, io.BytesIO()
        try: self._go('GET')
        finally: real.write(self.wfile.getvalue().split(b'\r\n\r\n', 1)[0] + b'\r\n\r\n'); self.wfile = real
    def do_DELETE(self): self._go('DELETE')
    def do_POST(self): self._go('POST')
    def do_PUT(self): self._go('PUT')

if not os.path.isfile(os.path.join(os.path.dirname(os.path.abspath(INDEX)), 'assets', 'js', 'app.js')):
    print('The app isn\'t built yet: run  npm install && npm run build  (or npm run watch) first.')
print('Demo running at http://127.0.0.1:%d  (password: demo)' % PORT)
ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
