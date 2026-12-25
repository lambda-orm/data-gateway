import { beforeEach } from 'vitest'
import { configure } from '@testing-library/react'

// what a test waits for (findBy…, waitFor) goes on as soon as it is there: the limit is only for what never comes, and one
// second was not enough on a loaded machine (the runners of the CI)
configure({ asyncUtilTimeout: 10000 })

// the last tabs chosen are kept: each test starts without them
beforeEach(() => { try { globalThis.localStorage?.removeItem('lambdaorm-ui:recent-tabs') } catch { /* none */ } })
