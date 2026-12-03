
import * as misc from './tools/misc'
import * as cc65 from './tools/cc65'
import * as dasm from './tools/dasm'
import * as sdcc from './tools/sdcc'
import * as remote from './tools/remote'
import * as acme from './tools/acme'
import * as oscar64 from './tools/oscar64'
import * as xa from './tools/xa'
import * as urust from './tools/urust'
import * as tass64 from './tools/tass64'


export const TOOLS = {
  'dasm': dasm.assembleDASM,
  'acme': acme.assembleACME,
  '64tass': tass64.assemble64TASS,
  'cc65': cc65.compileCC65,
  'ca65': cc65.assembleCA65,
  'ld65': cc65.linkLD65,
  'sdas6500': sdcc.assembleSDAS6500,
  'sdld6808': sdcc.linkSDLD6808,
  'sdcc': sdcc.compileSDCC,
  'wiz': misc.compileWiz,
  'remote': remote.buildRemote,
  'oscar64': oscar64.compileOscar64,
  'xa': xa.assembleXA,
  'urust': urust.compileUrust,
}
