import { describe, expect, it } from 'vitest'

import { assertValidGroupPlan } from '../src/features/extensions/group-tabs/validate'

describe('assertValidGroupPlan', () => {
  it('accepts a plan that covers every expected tab exactly once', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 3],
        },
        {
          name: 'Personal',
          tabIds: [2],
        },
      ],
    }, [1, 2, 3])).not.toThrow()
  })

  it.each([
    ['null', null, 'at least one group'],
    ['a missing groups list', {}, 'at least one group'],
    [
      'a non-array groups value',
      { groups: 'all' },
      'at least one group',
    ],
    [
      'a non-string group name',
      {
        groups: [
          {
            name: 1,
            tabIds: [1],
          },
        ],
      },
      'must not be blank',
    ],
    [
      'a non-array tab ID list',
      {
        groups: [
          { name: 'Work', tabIds: 1 },
        ],
      },
      'at least one tab ID',
    ],
    [
      'a non-integer tab ID',
      {
        groups: [
          {
            name: 'Work',
            tabIds: [1.5],
          },
        ],
      },
      'must be integers',
    ],
  ])('rejects %s', (_description, plan, error) => {
    expect(() => assertValidGroupPlan(plan, [1])).toThrow(error)
  })

  it('rejects an empty plan even when no tabs are expected', () => {
    expect(() => assertValidGroupPlan({ groups: [] }, [])).toThrow('at least one group')
  })

  it('rejects blank group names', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: '  ',
          tabIds: [1],
        },
      ],
    }, [1])).toThrow('must not be blank')
  })

  it('rejects empty groups', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        { name: 'Work', tabIds: [] },
      ],
    }, [])).toThrow('at least one tab ID')
  })

  it('rejects group names that differ only by case', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1],
        },
        {
          name: 'work',
          tabIds: [2],
        },
      ],
    }, [1, 2])).toThrow('unique case-insensitively')
  })

  it('rejects group names that differ only by surrounding whitespace', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1],
        },
        {
          name: ' Work ',
          tabIds: [2],
        },
      ],
    }, [1, 2])).toThrow('Group names must be unique case-insensitively')
  })

  it('rejects unknown tab IDs even when every expected ID is present', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2, 99],
        },
      ],
    }, [1, 2])).toThrow('unknown tab ID 99')
  })

  it('rejects duplicate tab IDs within a group', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 1, 2],
        },
      ],
    }, [1, 2])).toThrow('duplicate tab ID 1')
  })

  it('accepts only built-in names for the Kanban preset', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Backlog',
          tabIds: [1],
        },
      ],
    }, [1], 'kanban')).toThrow('not a built-in Kanban state')

    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'To Do',
          tabIds: [1],
        },
      ],
    }, [1], 'kanban')).not.toThrow()
  })

  it('rejects duplicate tab IDs across groups', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
        {
          name: 'Personal',
          tabIds: [2, 3],
        },
      ],
    }, [1, 2, 3])).toThrow('duplicate tab ID 2')
  })

  it('rejects omitted tab IDs', () => {
    expect(() => assertValidGroupPlan({
      groups: [
        {
          name: 'Work',
          tabIds: [1, 2],
        },
      ],
    }, [1, 2, 3])).toThrow('omits tab ID 3')
  })
})
