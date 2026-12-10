"""Builds lib/schema.de.json and lib/schema.en.json, the settings catalog of the launcher, from a TotK Recomp source checkout.

Sources (all read, never changed):
  runtime/cfg.c          metas[]: default, accepted values, live or restart; sections[]: the totk.ini section
  runtime/ui/menu.cpp    the in-game settings menu (F1): tabs, groups, rows, slider ranges, choice names
  runtime/ui_text.c      the menu texts in German and English (the other language where one has none)
  totk.ini.example       every key the player file knows, with its English description
  docs/settings.md       the remaining keys with a safety rating

Run: py -3 tools/gen-schema.py <path to totk-pc-recomp checkout>
"""
import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'lib', 'schema.%s.json')
# the launcher's own words inside generated option names
WORDS = {'de': {'only_143': ' (nur 1.4.3)', 'vk_device': 'Vulkan-Gerät %d'},
         'en': {'only_143': ' (1.4.3 only)', 'vk_device': 'Vulkan device %d'}}


def read(path):
    with open(path, encoding='utf-8') as f:
        return f.read()


def c_unescape(s):
    out, i = [], 0
    while i < len(s):
        c = s[i]
        if c == '\\' and i + 1 < len(s):
            n = s[i + 1]
            out.append({'n': '\n', 't': '\t', '"': '"', '\\': '\\', "'": "'"}.get(n, n))
            i += 2
            continue
        out.append(c)
        i += 1
    return ''.join(out)


STR = r'"(?:[^"\\]|\\.)*"'


def join_strings(blob):
    return ''.join(c_unescape(m[1:-1]) for m in re.findall(STR, blob))


# ---- ui_text.c -------------------------------------------------------------------------------------------------------

def parse_texts(src, table):
    start = src.index('static const char *const %s[UI_TEXT_COUNT] = {' % table)
    end = src.index('\n};', start)
    body = src[start:end]
    texts = {}
    # [UI_X] = "..." "..." (string pieces may span lines)
    for m in re.finditer(r'\[(UI_[A-Z0-9_]+)\]\s*=\s*((?:' + STR + r'\s*)+)', body):
        texts[m.group(1)] = join_strings(m.group(2))
    return texts


# ---- cfg.c -----------------------------------------------------------------------------------------------------------

def parse_cfg(src):
    metas = {}
    block = src[src.index('static const CfgMeta metas[] = {'):]
    block = block[:block.index('\n};')]
    for m in re.finditer(r'\{"([A-Z0-9_]+)", "([^"]*)", (?:"([^"]*)"|NULL), (LIVE|RESTART)\}', block):
        key, default, values, live = m.groups()
        metas[key] = {'default': default, 'values': values.split('|') if values else None, 'live': live == 'LIVE'}
    sections = {}
    block = src[src.index('static const struct { const char *key, *section; } sections[] = {'):]
    block = block[:block.index('\n};')]
    for m in re.finditer(r'\{"([A-Z0-9_]+)", "([^"]+)"\}', block):
        sections[m.group(1)] = m.group(2)
    known = set()
    block = src[src.index('static const char *const known[] = {'):]
    block = block[:block.index('\n};')]
    for m in re.finditer(r'"([A-Z0-9_]+)"', block):
        known.add(m.group(1))
    return metas, sections, known


# ---- menu.cpp --------------------------------------------------------------------------------------------------------

def split_args(s):
    args, depth, cur, i = [], 0, [], 0
    while i < len(s):
        c = s[i]
        if c == '"':
            m = re.match(STR, s[i:])
            cur.append(m.group(0))
            i += len(m.group(0))
            continue
        if c in '([{':
            depth += 1
        elif c in ')]}':
            depth -= 1
        if c == ',' and depth == 0:
            args.append(''.join(cur).strip())
            cur = []
        else:
            cur.append(c)
        i += 1
    if ''.join(cur).strip():
        args.append(''.join(cur).strip())
    return args


def call_args(text, open_paren):
    """The argument list of the call whose '(' is at open_paren, and the index after its ')'."""
    depth, i = 0, open_paren
    while i < len(text):
        c = text[i]
        if c == '"':
            m = re.match(STR, text[i:])
            i += len(m.group(0))
            continue
        if c == '(':
            depth += 1
        elif c == ')':
            depth -= 1
            if depth == 0:
                return split_args(text[open_paren + 1:i]), i + 1
        i += 1
    raise ValueError('unbalanced call')


def parse_functions(src):
    funcs = {}
    for m in re.finditer(r'^(?:static )?(?:void|bool|int|const char \*)\s*(\w+)\(([^)]*)\)\s*\{\s*$', src, re.M):
        name = m.group(1)
        end = src.index('\n}\n', m.end())
        funcs[name] = {'params': m.group(2), 'body': src[m.end():end]}
    return funcs


def find_array(name, *texts):
    """Elements of `<type> name[...] = {...};` in the first text that declares it."""
    pat = re.compile(r'\b' + re.escape(name) + r'\[[^\]]*\]\s*=\s*\{([^{}]*)\}', re.S)
    for t in texts:
        m = pat.search(t)
        if m:
            return split_args(m.group(1).strip().rstrip(','))
    return None


def key_name(arg):
    m = re.fullmatch(r'"TOTK_([A-Z0-9_]+)"', arg.strip())
    return m.group(1) if m else None


def num(s):
    s = s.strip().rstrip('f')
    v = float(s)
    return int(v) if v.is_integer() else v


class Menu:
    def __init__(self, src, first, second):
        self.src = src
        self.funcs = parse_functions(src)
        self.first, self.second = first, second
        self.rows = {}

    def text(self, ident):
        ident = ident.strip()
        return self.first.get(ident) or self.second.get(ident) or ''

    def element_name(self, el, body):
        el = el.strip()
        m = re.fullmatch(r'menu_text\((UI_[A-Z0-9_]+)\)', el)
        if m:
            return self.text(m.group(1))
        if el.startswith('"'):
            return join_strings(el)
        if re.fullmatch(r'UI_[A-Z0-9_]+', el):
            return self.text(el)
        return None

    def choice_list(self, key, args, body):
        vals = find_array(args[2].strip(), body) if re.fullmatch(r'\w+', args[2].strip()) else None
        if not vals and 'menu_text(ids[i])' in body:
            m = re.search(r'static const char \*const (\w+)\[[^\]]*\]\s*=', body)
            vals = find_array(m.group(1), body) if m else None
        values = [join_strings(v) if v.startswith('"') else None for v in vals] if vals else None
        names = None
        n_arg = args[3].strip()
        if re.fullmatch(r'\w+', n_arg):
            arr = find_array(n_arg, body)
            if arr and len(arr) == len(values or arr):
                names = [self.element_name(e, body) for e in arr]
        if values and not names:
            names = list(values)
            m = re.search(r'names\[0\]\s*=\s*menu_text\((UI_[A-Z0-9_]+)\)', body)
            if m:
                names[0] = self.text(m.group(1))
            ids = find_array('ids', body)
            if ids and len(ids) == len(values) and 'menu_text(ids[i])' in body:
                names = [self.text(i) for i in ids]
            if '"%s %%"' in body:
                names = [names[0]] + [v + ' %' for v in values[1:]]
            if '"%d × %d"' in body or '"%d × %d"' in body:
                names = [v.replace('x', ' × ') for v in values]
        return values, names

    def walk(self, fname, tab, group, out, depth=0, call_args_=None):
        f = self.funcs.get(fname)
        if not f or depth > 4:
            return group
        body = f['body']
        pat = re.compile(r'\b(opt_group|opt_toggle|opt_choice_list|opt_choice|opt_slider|row_threads|row_set_or_not'
                         r'|row_\w+|rows_\w+|mods_builtin_rows)\(')
        pos = 0
        while True:
            m = pat.search(body, pos)
            if not m:
                break
            kind = m.group(1)
            try:
                args, pos = call_args(body, m.end() - 1)
            except ValueError:
                pos = m.end()
                continue
            if kind == 'opt_group':
                group = self.text(args[0])
                out.append({'type': 'group', 'label': group})
                continue
            if kind in ('opt_toggle', 'opt_choice', 'opt_choice_list', 'opt_slider', 'row_threads', 'row_set_or_not'):
                key = key_name(args[0])
                if not key:
                    continue
                row = {'key': key, 'tab': tab, 'group': group, 'label': self.text(args[1])}
                if kind == 'opt_toggle':
                    row.update(kind='toggle', desc=self.text(args[2]),
                               inverted=len(args) > 3 and args[3].strip() == 'true')
                elif kind == 'opt_choice':
                    row.update(kind='choice', desc=self.text(args[4]))
                    ids = find_array(args[2].strip(), body)
                    row['names'] = [self.text(i) for i in ids] if ids else None
                elif kind == 'opt_choice_list':
                    row.update(kind='choice', desc=self.text(args[5]))
                    row['values'], row['names'] = self.choice_list(key, args, body)
                elif kind == 'opt_slider':
                    row.update(kind='slider', desc=self.text(args[4]), min=num(args[2]), max=num(args[3]),
                               step=num(args[5]) if len(args) > 5 else 1,
                               fmt=join_strings(args[6]) if len(args) > 6 else '%g')
                elif kind == 'row_threads':
                    tb = self.funcs['row_threads']['body']
                    vals = [join_strings(v) for v in find_array('vals', tb)]
                    row.update(kind='choice', desc=self.text(args[2]), values=vals,
                               names=[self.text('UI_MENU_AUTO')] + vals[1:])
                elif kind == 'row_set_or_not':
                    row.update(kind='choice', desc=self.text(args[2]), values=['', join_strings(args[3])],
                               names=[self.text('UI_MENU_OFF'), self.text('UI_MENU_ON')])
                if key not in self.rows:
                    self.rows[key] = row
                    out.append({'type': 'setting', 'key': key.lower()})
                continue
            # a row helper without arguments: inline its rows
            if not args and kind in self.funcs:
                group = self.walk(kind, tab, group, out, depth + 1)
        return group


TABS = [('tab_screen', 'screen', 'UI_MENU_TAB_SCREEN'), ('tab_game', 'game', 'UI_MENU_TAB_GAME'),
        ('tab_sound', 'sound', 'UI_MENU_TAB_SOUND'), ('tab_controls', 'controls', 'UI_MENU_TAB_CONTROLS'),
        ('tab_menu', 'menu', 'UI_MENU_TAB_MENU'), ('tab_mods', 'mods', 'UI_MENU_TAB_MODS'),
        ('tab_advanced', 'advanced', 'UI_MENU_TAB_ADVANCED')]


# ---- totk.ini.example and docs/settings.md ---------------------------------------------------------------------------

def parse_example(src, known):
    sections, current, para = [], None, []
    keys = {}
    for line in src.splitlines():
        s = line.strip()
        sec = re.fullmatch(r'\[([^\]]+)\]', s)
        if sec:
            current = {'name': sec.group(1), 'keys': []}
            sections.append(current)
            para = []
            continue
        if not s:
            para = []
            continue
        if not s.startswith('#') or current is None:
            continue
        body = s[1:].strip()
        m = re.fullmatch(r'([a-z][a-z0-9_]*)\s*=\s*(.*)', body)
        if m and (m.group(1).upper() in known or m.group(1).startswith('cheat_')):
            k = m.group(1)
            if k not in keys:
                keys[k] = {'section': current['name'], 'example': m.group(2).strip(), 'descEn': ' '.join(para).strip()}
                current['keys'].append(k)
            para = []
        else:
            para.append(body)
    return sections, keys


def parse_settings_doc(src):
    out = {}
    for m in re.finditer(r'^\| `([a-z0-9_]+)`(?: \(default `([^`]*)`\))? \| (.*?) \| (.*?) \| ([^|]+) \|\s*$', src, re.M):
        out[m.group(1)] = {'docDefault': m.group(2), 'descEn': m.group(3).strip(), 'effectEn': m.group(4).strip(),
                           'safety': m.group(5).strip()}
    return out


def main():
    repo = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, '..', '_ref', 'totk-pc-recomp')
    repo = os.path.abspath(repo)
    for lang in ('de', 'en'):
        build(repo, lang)


def build(repo, lang):
    words = WORDS[lang]
    out_path = OUT % lang
    ui = read(os.path.join(repo, 'runtime', 'ui_text.c'))
    de, en = parse_texts(ui, 'text_de'), parse_texts(ui, 'text_en')
    # texts every language shares (the language names): a macro above the first table
    head = ui[:ui.index('static const char *const text_en')]
    common = {m.group(1): join_strings(m.group(2))
              for m in re.finditer(r'\[(UI_[A-Z0-9_]+)\]\s*=\s*((?:' + STR + r'\s*)+)', head)}
    en, de = {**common, **en}, {**common, **de}
    metas, sections, known = parse_cfg(read(os.path.join(repo, 'runtime', 'cfg.c')))
    first, second = (de, en) if lang == 'de' else (en, de)
    menu = Menu(read(os.path.join(repo, 'runtime', 'ui', 'menu.cpp')), first, second)
    tabs = []
    for fname, tid, label in TABS:
        items = []
        menu.walk(fname, tid, None, items)
        # drop group headings without a setting after them
        kept = []
        for i, it in enumerate(items):
            if it['type'] == 'group' and (i + 1 >= len(items) or items[i + 1]['type'] == 'group'):
                continue
            kept.append(it)
        if any(it['type'] == 'setting' for it in kept):
            tabs.append({'id': tid, 'label': menu.text(label), 'items': kept})
    ini_sections, example = parse_example(read(os.path.join(repo, 'totk.ini.example')), known)
    doc = parse_settings_doc(read(os.path.join(repo, 'docs', 'settings.md')))

    settings = {}
    for key, row in menu.rows.items():
        k = key.lower()
        meta = metas.get(key, {})
        s = dict(row)
        s['key'] = k
        del s['tab']
        s['tab'] = row['tab']
        s['default'] = meta.get('default', example.get(k, {}).get('example', ''))
        s['live'] = meta.get('live', False)
        s['section'] = sections.get(key) or example.get(k, {}).get('section') or 'performance'
        if s['kind'] == 'choice' and not s.get('values'):
            vals = list(meta.get('values') or [])
            if meta.get('default', None) == '':
                vals = [''] + vals
            s['values'] = vals
        if s['kind'] == 'toggle':
            s['values'] = ['0', '1']
        if s['kind'] == 'choice':
            names = s.get('names') or []
            vals = s['values'] or []
            s['options'] = [{'value': v, 'label': (names[i] if i < len(names) and names[i] else (v or menu.text('UI_MENU_AUTO')))}
                            for i, v in enumerate(vals)]
            s.pop('names', None)
            s.pop('values', None)
        if k in example:
            s['descEn'] = example[k]['descEn']
        if k in doc:
            s['safety'] = doc[k]['safety']
        settings[k] = s

    # rows whose choices the running game lists (devices, languages of the game build)
    auto = menu.text('UI_MENU_AUTO')
    m = re.search(r'ui_text_game_langs\(.*?all\[\] = \{(.*?)\};', ui, re.S)
    if m and 'lang' in settings:
        langs = re.findall(r'\{"([^"]+)", (UI_[A-Z0-9_]+), (\d+)\}', m.group(1))
        settings['lang']['options'] = [{'value': '', 'label': menu.text('UI_MENU_GAME_LANG_AUTO') or auto}] + [
            {'value': c, 'label': menu.text(n) + (words['only_143'] if int(v) else '')} for c, n, v in langs]
    if 'gpu_index' in settings:
        settings['gpu_index']['options'] = [{'value': '', 'label': menu.text('UI_MENU_GPU_AUTO') or auto}] + [
            {'value': str(i), 'label': words['vk_device'] % i} for i in range(4)]
    if 'audio_device' in settings:
        s = settings['audio_device']
        s['kind'] = 'text'
        s['placeholder'] = menu.text('UI_MENU_AUDIO_DEVICE_DEFAULT')
        s.pop('options', None)
    if 'window_size' in settings and len(settings['window_size'].get('options', [])) < 3:
        sizes = ['1280x720', '1600x900', '1920x1080', '2560x1440', '3840x2160']
        settings['window_size']['options'] = [{'value': v, 'label': v.replace('x', ' × ')} for v in sizes]

    # every other key of the player file and of docs/settings.md: text rows of the expert view
    for k, ex in example.items():
        if k in settings:
            continue
        meta = metas.get(k.upper(), {})
        settings[k] = {'key': k, 'kind': 'text', 'label': k, 'desc': '', 'descEn': ex['descEn'],
                       'default': meta.get('default', ex['example']), 'section': ex['section'],
                       'live': meta.get('live', False), 'tab': None, 'group': None}
        if k in doc:
            settings[k]['safety'] = doc[k]['safety']

    try:
        rev = subprocess.run(['git', '-C', repo, 'rev-parse', '--short', 'HEAD'], capture_output=True, text=True).stdout.strip()
    except OSError:
        rev = ''
    version = read(os.path.join(repo, 'VERSION')).strip() if os.path.exists(os.path.join(repo, 'VERSION')) else ''
    texts = {k: menu.text('UI_MENU_' + k.upper()) for k in
             ('on', 'off', 'auto', 'default_mark', 'after_restart', 'adv_warning', 'title')}
    schema = {'lang': lang, 'source': {'repo': 'valentderah/totk-pc-recomp', 'version': version, 'commit': rev},
              'texts': texts, 'tabs': tabs, 'iniSections': [{'name': s['name'], 'keys': s['keys']} for s in ini_sections],
              'settings': settings}
    with open(out_path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(schema, f, ensure_ascii=False, indent=1)
    menu_rows = sum(1 for t in tabs for it in t['items'] if it['type'] == 'setting')
    print(f'{out_path}: {len(tabs)} tabs, {menu_rows} menu rows, {len(settings)} keys in all')
    missing = [s['key'] for s in settings.values() if s['kind'] == 'choice' and
               any(o['label'] == o['value'] and not o['value'].isdigit() for o in s['options'])]
    print('choices with raw value names:', ', '.join(missing) or '-')
    empty = [s['key'] for s in settings.values() if s['kind'] != 'text' and (not s['label'] or not s['desc'])]
    print('menu rows without label or description:', ', '.join(empty) or '-')


if __name__ == '__main__':
    main()
