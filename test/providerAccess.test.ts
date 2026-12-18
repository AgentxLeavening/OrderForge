import { afterEach, describe, expect, it } from 'vitest'
import {
  isProviderPausedForUser,
  isUserInAllowList,
  parseAllowList,
  pausedProvidersForUser,
} from '../lib/providerAccess'

const ORIGINAL = process.env.ETSY_ALLOWED_USERS
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.ETSY_ALLOWED_USERS
  else process.env.ETSY_ALLOWED_USERS = ORIGINAL
})

const owner = { id: 'aaaa-1111', email: 'Owner@Example.com' }
const other = { id: 'bbbb-2222', email: 'someone@example.com' }

describe('parseAllowList', () => {
  it('splits, trims, lowercases and drops blanks', () => {
    expect(parseAllowList(' A@b.com, ,id-1 ,')).toEqual(['a@b.com', 'id-1'])
    expect(parseAllowList(undefined)).toEqual([])
  })
})

describe('isUserInAllowList', () => {
  it('matches by user id or by email, case-insensitively', () => {
    expect(isUserInAllowList(['aaaa-1111'], owner)).toBe(true)
    expect(isUserInAllowList(['owner@example.com'], owner)).toBe(true)
    expect(isUserInAllowList(['owner@example.com'], other)).toBe(false)
    expect(isUserInAllowList([], owner)).toBe(false)
  })
})

describe('isProviderPausedForUser', () => {
  it('pauses Etsy for everyone when the allow list is unset', () => {
    delete process.env.ETSY_ALLOWED_USERS
    expect(isProviderPausedForUser('etsy', owner)).toBe(true)
  })

  it('opens Etsy only to listed accounts', () => {
    process.env.ETSY_ALLOWED_USERS = 'owner@example.com'
    expect(isProviderPausedForUser('etsy', owner)).toBe(false)
    expect(isProviderPausedForUser('etsy', other)).toBe(true)
  })

  it('leaves providers without an allow list alone', () => {
    delete process.env.ETSY_ALLOWED_USERS
    expect(isProviderPausedForUser('ebay', other)).toBe(false)
    expect(pausedProvidersForUser(['etsy', 'ebay', 'shopify'], other)).toEqual(['etsy'])
  })
})
