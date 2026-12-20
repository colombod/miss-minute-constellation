from unittest import TestCase
from reconcile import plan


class Reconcile(TestCase):
    def test_isolation(self):
        with self.assertRaises(ValueError):
            plan('a'*32, 'b'*32, [], [], {})
        with self.assertRaises(ValueError):
            plan('a'*32, 'a'*32, [(0,'one'), (0,'two')], [], {})

    def test_decisions_are_bound_and_idempotent(self):
        owner = 'a'*32
        facts = [(1,'theme is Maple'), (3,'use Maple'), (7,'sample'), (9,'edited')]
        decisions = {(owner,1,facts[0][1]):('theme','Maple'),
                     (owner,3,facts[1][1]):('Theme','Maple'),
                     (owner,7,'sample'):'exclude', (owner,9,'original'):('lang','en')}
        def read(rows):
            return plan(owner, owner, facts, rows, decisions)
        self.assertEqual(read([]), {1:'candidate',3:'duplicate',7:'excluded',9:'review'})
        item = dict(audience={'kind':'owner'}, key='Theme', state='active',
                    selected_candidate_id='a', candidates=[dict(id='a',statement='Maple')])
        self.assertEqual(read([item])[1], 'matched')
        for state in ('retracted','conflicted','superseded'):
            self.assertEqual(read([dict(item,state=state)])[1], 'review')
        self.assertEqual(read([item,item])[1], 'review')
        self.assertEqual(read([dict(item,audience={'kind':'public'})])[1], 'candidate')
        item['candidates'][0]['statement'] = 'Oak'
        self.assertEqual(read([item])[1], 'review')
        decisions[owner,3,'use Maple'] = ('theme','Elm')
        self.assertEqual(read([])[1], 'review')
        self.assertEqual(read([])[3], 'review')
