"""Plan an owner-reviewed Eve import. No network, writes or inferred keys."""
import re
import unicodedata


def normalize(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError('Missing field')
    return ' '.join(unicodedata.normalize('NFC', value).split())


def plan(owner, source, entries, native, decisions):
    """Compare one verified principal's reviewed entries with a full native snapshot.

    Bind decisions to (principal, permanent entry number, original text).
    A number alone cannot authorize an edit. Return only counts and entry numbers.
    """
    if not re.fullmatch('[a-f0-9]{32}', owner) or owner != source:
        raise ValueError('Separate principal. Never merge by display name.')
    index = {}
    for item in native:
        if item['audience'] == {'kind':'owner'}:
            index.setdefault(normalize(item['key']).casefold(), []).append(item)
    result = {}
    mappings = {}
    for number, text in entries:
        if type(number) is not int or number < 0 or number in result:
            raise ValueError('Expected unique permanent entry numbers')
        normalize(text)
        result[number] = 'review'
        decision = decisions.get((source, number, text))
        if decision is None:
            continue
        if decision == 'exclude':
            result[number] = 'excluded'
            continue
        key, statement = decision
        mappings.setdefault(normalize(key).casefold(), []).append((number, normalize(statement)))
    for key, group in mappings.items():
        rows = index.get(key, [])
        if len(set(s for _,s in group)) > 1 or len(rows) > 1:
            continue
        state = 'candidate'
        if rows:
            row, = rows
            if row['state'] != 'active':
                continue
            chosen = [normalize(c['statement']) for c in row['candidates']
                      if c['id'] == row['selected_candidate_id']]
            if chosen != [group[0][1]]:
                continue
            state = 'matched'
        for i, (number, _) in enumerate(sorted(group)):
            result[number] = state if not i else 'duplicate'
    return result
