// engine2/overrides/index.js —— 个别角色的手写机制（覆盖/补充自动解析）
// 结构：OVERRIDES = { [charId]: { patchKit(kit, member) → kit, hooks: { onBattleStart, onTurnStart, onAction, onHit, onEnemyTurn, actions } } }
// 所有 hook 接收 api 对象：{ state, ctx, index, member, unit, stats(), deal(hit, note, entry), addBuff(effect), gainEnergy(v), gainSP(v), log(entry) }
//   onAction 额外参数 { skill, code, entry, phase: 'before'|'after' }
//   onHit    额外参数 { hit, result: { per, total, targets }, dot? } —— 返回数字则替换该段伤害
//   actions  额外参数 { defaults: [{ code, slot }], mode } —— 返回动作数组替换默认候选；动作可为 { code, slot } 或 { code, run(api) }
// 状态存放：只能写入 api.unit.custom / api.state.custom（纯 JSON，beam search 会深拷贝）。
//
// 每角色一个文件：engine2/overrides/<id>_<name>.js（导出 override）；欢愉共用机制见 _elation.js，说明见 README.md。
import { override as silverwolf999 } from './1506_silverwolf999.js'
import { override as sparxie } from './1501_sparxie.js'
import { override as pearl } from './1503_pearl.js'
import { override as aha } from './1511_aha.js'
import { override as firefly } from './1310_firefly.js'
import { override as imbibitor } from './1213_imbibitor.js'
import { override as jingliu } from './1212_jingliu.js'
import { override as acheron } from './1308_acheron.js'
import { override as blade } from './1205_blade.js'
import { override as blackswan } from './1307_blackswan.js'
import { override as sparkle } from './1306_sparkle.js'
import { override as robin } from './1309_robin.js'
import { override as ruanmei } from './1303_ruanmei.js'

import { override as bronya } from './1101_bronya.js'
import { override as seele } from './1102_seele.js'
import { override as pela } from './1106_pela.js'
import { override as tingyun } from './1202_tingyun.js'
import { override as huohuo } from './1217_huohuo.js'
import { override as gallagher } from './1301_gallagher.js'
import { override as harmony } from './8005_harmony.js'

import { override as kafka } from './1005_kafka.js'
import { override as jiaoqiu } from './1218_jiaoqiu.js'

import { override as topaz } from './1112_topaz.js'
import { override as feixiao } from './1220_feixiao.js'
import { override as moze } from './1223_moze.js'
import { override as aventurine } from './1304_aventurine.js'
import { override as welt } from './1004_welt.js'
import { override as silverwolf } from './1006_silverwolf.js'
import { override as castorice } from './1407_castorice.js'
import { override as hyacine } from './1409_hyacine.js'
import { override as remembrance } from './8007_remembrance.js'
import { override as tribbie } from './1403_tribbie.js'
import { override as jingyuan } from './1204_jingyuan.js'
import { override as sunday } from './1313_sunday.js'
import { override as lingsha } from './1222_lingsha.js'
import { override as fugue } from './1225_fugue.js'
import { override as boothill } from './1315_boothill.js'
import { override as aglaea } from './1402_aglaea.js'
import { override as evernight } from './1413_evernight.js'
import { override as march } from './1001_march.js'
import { override as clara } from './1107_clara.js'
import { override as yunli } from './1221_yunli.js'
import { override as cyrene } from './1415_cyrene.js'
import { override as himeko } from './1003_himeko.js'
import { override as herta } from './1013_herta.js'
import { override as summeretto } from './1512_summeretto.js'
import { override as jade } from './1314_jade.js'
import { override as theherta } from './1401_theherta.js'
import { override as anaxa } from './1405_anaxa.js'
import { override as serval } from './1103_serval.js'
import { override as natasha } from './1105_natasha.js'
import { override as lynx } from './1110_lynx.js'
import { override as luocha } from './1203_luocha.js'
import { override as bailu } from './1211_bailu.js'
import { override as hysilens } from './1410_hysilens.js'
import { override as gepard } from './1104_gepard.js'
import { override as fuxuan } from './1208_fuxuan.js'
import { override as sampo } from './1108_sampo.js'
import { override as hook } from './1109_hook.js'
import { override as luka } from './1111_luka.js'
import { override as sushang } from './1206_sushang.js'
import { override as guinaifen } from './1210_guinaifen.js'
import { override as xueyi } from './1214_xueyi.js'
import { override as rappa } from './1317_rappa.js'
import { override as dahlia } from './1321_dahlia.js'
import { override as qingque } from './1201_qingque.js'
import { override as argenti } from './1302_argenti.js'
import { override as asta } from './1009_asta.js'
import { override as yukong } from './1207_yukong.js'
import { override as hanya } from './1215_hanya.js'
import { override as ratio } from './1305_ratio.js'
import { override as cipher } from './1406_cipher.js'
import { override as physical } from './8001_physical.js'
import { override as preservation } from './8003_preservation.js'
import { override as saber } from './1014_saber.js'
import { override as gilgamesh } from './1509_gilgamesh.js'
import { override as danheng } from './1002_danheng.js'
import { override as arlan } from './1008_arlan.js'
import { override as yanqing } from './1209_yanqing.js'
import { override as misha } from './1312_misha.js'
import { override as archer } from './1015_archer.js'
import { override as hunt } from './1224_hunt.js'
import { override as ashveil } from './1504_ashveil.js'
import { override as rin } from './1508_rin.js'
import { override as yaoguang } from './1502_yaoguang.js'
import { override as evanescia } from './1505_evanescia.js'
import { override as waveflair } from './1513_waveflair.js'
import { override as elation } from './8009_elation.js'
import { override as mydei } from './1404_mydei.js'
import { override as cerydra } from './1412_cerydra.js'
import { override as permansor } from './1414_permansor.js'
import { override as phainon } from './1408_phainon.js'
import { override as mortenax } from './1507_mortenax.js'
import { override as himekonova } from './1510_himekonova.js'
export var OVERRIDES = {
  1510: himekonova,
  1507: mortenax,
  1408: phainon,
  1414: permansor,
  1412: cerydra,
  1404: mydei,
  8009: elation,
  8010: elation,
  1513: waveflair,
  1505: evanescia,
  1502: yaoguang,
  1508: rin,
  1504: ashveil,
  1224: hunt,
  1015: archer,
  1312: misha,
  1209: yanqing,
  1008: arlan,
  1002: danheng,
  1509: gilgamesh,
  1014: saber,
  8003: preservation,
  8004: preservation,
  8001: physical,
  8002: physical,
  1406: cipher,
  1305: ratio,
  1215: hanya,
  1207: yukong,
  1009: asta,
  1302: argenti,
  1201: qingque,
  1321: dahlia,
  1317: rappa,
  1214: xueyi,
  1210: guinaifen,
  1206: sushang,
  1111: luka,
  1109: hook,
  1108: sampo,
  1208: fuxuan,
  1104: gepard,
  1410: hysilens,
  1211: bailu,
  1203: luocha,
  1110: lynx,
  1105: natasha,
  1103: serval,
  1405: anaxa,
  1401: theherta,
  1314: jade,
  1512: summeretto,
  1013: herta,
  1003: himeko,
  1415: cyrene,
  1221: yunli,
  1107: clara,
  1001: march,
  1413: evernight,
  1402: aglaea,
  1315: boothill,
  1225: fugue,
  1222: lingsha,
  1313: sunday,
  1204: jingyuan,
  1403: tribbie,
  8007: remembrance,
  8008: remembrance,
  1409: hyacine,
  1407: castorice,
  1006: silverwolf,
  1004: welt,
  1304: aventurine,
  1223: moze,
  1220: feixiao,
  1112: topaz,
  1101: bronya,
  1102: seele,
  1106: pela,
  1202: tingyun,
  1217: huohuo,
  1301: gallagher,
  8005: harmony,
  8006: harmony,
  1005: kafka,
  1218: jiaoqiu,
  // 欢愉四人（v1 完美轴移植）
  1506: silverwolf999,
  1501: sparxie,
  1503: pearl,
  1511: aha,
  // 强化形态 / 特殊资源
  1310: firefly,
  1213: imbibitor,
  1212: jingliu,
  1308: acheron,
  1205: blade,
  1307: blackswan,
  1306: sparkle,
  1309: robin,
  1303: ruanmei,
}
