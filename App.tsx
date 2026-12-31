import {
  EntityTypes,
  ExpoCalendar,
  ExpoCalendarEvent,
  Frequency,
  getCalendars,
  requestCalendarPermissions,
} from 'expo-calendar';
import Storage from 'expo-sqlite/kv-store';
import { StatusBar } from 'expo-status-bar';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import {
  NOTIFY_DAYS,
  RECURRENCE_LAST_DAY,
  addDays,
  alarmOffsetMinutes,
  findOwnEvents,
  lastDayOfMonth,
  makeMarker,
  startOfDay,
} from './src/calendar/trialPlan.ts';

type Kind = 'once' | 'monthly' | 'notify';
type Saved = { id: string; marker: string; calendarId: string; calendarName: string };

const LABEL: Record<Kind, string> = {
  once: '1回だけの予定',
  monthly: '月の最終日のくり返し',
  notify: '通知テストの予定',
};

const load = <T,>(key: string): T | null => {
  const text = Storage.getItemSync(key);
  return text ? (JSON.parse(text) as T) : null;
};
const save = (key: string, value: unknown) => Storage.setItemSync(key, JSON.stringify(value));

const day = (value: Date | string) => new Date(value).toLocaleDateString('ja-JP');
const calendarName = (c: ExpoCalendar) => `${c.source?.name ?? '不明'}：${c.title}`;

// 上書き導入でデータが残るかを確かめるための記録（起動のたびに1回だけ数える）
function recordLaunch() {
  const first = load<string>('firstLaunch') ?? new Date().toLocaleString('ja-JP');
  const count = (load<number>('launchCount') ?? 0) + 1;
  save('firstLaunch', first);
  save('launchCount', count);
  return { first, count };
}

let launch: ReturnType<typeof recordLaunch> | { error: string };
try {
  launch = recordLaunch();
} catch (e) {
  launch = { error: String(e) };
}

/** 保存した予定を探す。見つけ方（ID／印）も返す。 */
async function findSaved(saved: Saved) {
  const calendar = await ExpoCalendar.get(saved.calendarId);
  const today = startOfDay(new Date());
  const events = await calendar.listEvents(addDays(today, -400), addDays(today, 760));
  return findOwnEvents(events, saved.id, saved.marker);
}

export default function App() {
  const [calendars, setCalendars] = useState<ExpoCalendar[]>([]);
  const [selected, setSelected] = useState(() => load<{ id: string; name: string }>('calendar'));
  const [records, setRecords] = useState<Record<Kind, Saved | null>>(() => ({
    once: load<Saved>('event.once'),
    monthly: load<Saved>('event.monthly'),
    notify: load<Saved>('event.notify'),
  }));
  const [logs, setLogs] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const log = (message: string) =>
    setLogs((old) => [`${new Date().toLocaleTimeString('ja-JP')} ${message}`, ...old]);

  const setRecord = (kind: Kind, value: Saved | null) => {
    if (value) save(`event.${kind}`, value);
    else Storage.removeItemSync(`event.${kind}`);
    setRecords((old) => ({ ...old, [kind]: value }));
  };

  const run = async (name: string, action: () => Promise<string>) => {
    if (busy) return;
    setBusy(true);
    try {
      log(`成功 ${name}：${await action()}`);
    } catch (e) {
      log(`失敗 ${name}：${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };

  const showCalendars = () =>
    run('カレンダー一覧', async () => {
      const permission = await requestCalendarPermissions();
      if (!permission.granted) {
        throw new Error(
          'カレンダーの利用が許可されていません。iPhoneの「設定」→アプリ→「サブスク管理」→カレンダー→「フルアクセス」にしてください'
        );
      }
      const list = (await getCalendars(EntityTypes.EVENT)).filter((c) => c.allowsModifications);
      setCalendars(list);
      return `書き込めるカレンダー ${list.length}件`;
    });

  const create = (kind: Kind) =>
    run(`${LABEL[kind]}を作る`, async () => {
      if (!selected) throw new Error('先にカレンダーを選んでください');
      if (records[kind]) throw new Error('作成済みです。先に「消す」を押してください');
      const calendar = await ExpoCalendar.get(selected.id);
      const now = new Date();
      const marker = makeMarker(kind, now);
      const alarms = [{ relativeOffset: alarmOffsetMinutes(NOTIFY_DAYS) }];
      let details: Parameters<ExpoCalendar['createEvent']>[0];
      if (kind === 'notify') {
        const start = new Date(now.getTime() + 3 * 60_000);
        details = {
          title: '【お試し】通知テスト',
          startDate: start,
          endDate: new Date(start.getTime() + 15 * 60_000),
          alarms: [{ relativeOffset: 0 }],
        };
      } else {
        const date = kind === 'once' ? addDays(now, NOTIFY_DAYS + 1) : lastDayOfMonth(now);
        details = {
          title:
            kind === 'once' ? '【サブスク更新】Netflix 1,490円' : '【サブスク更新】月末お試し 500円',
          startDate: date,
          endDate: date,
          allDay: true,
          alarms,
          ...(kind === 'monthly' && {
            recurrenceRule: { frequency: Frequency.MONTHLY, daysOfTheMonth: RECURRENCE_LAST_DAY },
          }),
        };
      }
      const event = await calendar.createEvent({ ...details, notes: marker });
      setRecord(kind, {
        id: event.id,
        marker,
        calendarId: selected.id,
        calendarName: selected.name,
      });
      return `${day(details.startDate!)} に作成（予定ID ${event.id}）`;
    });

  const find = async (kind: Kind) => {
    const saved = records[kind];
    if (!saved) throw new Error('まだ作っていません');
    const result = await findSaved(saved);
    const how = result.by === 'id' ? '保存したIDで発見' : 'IDでは見つからず、印で発見';
    return { saved, how, ...result };
  };

  const change = (kind: 'once' | 'monthly') =>
    run(`${LABEL[kind]}を変える`, async () => {
      const { saved, how, found } = await find(kind);
      const target = found[0];
      if (!target) throw new Error('予定が見つかりません');
      if (kind === 'once') {
        const date = addDays(new Date(target.startDate), 1);
        await target.update({
          title: '【サブスク更新】Netflix 1,590円（変更後）',
          startDate: date,
          endDate: date,
        });
      } else {
        await target
          .getOccurrenceSync({ futureEvents: true })
          .update({ title: '【サブスク更新】月末お試し 600円（変更後）' });
      }
      // くり返しを変えるとIDが変わることがあるので、読み直して保存する
      const after = await findSaved(saved);
      if (after.found[0]) setRecord(kind, { ...saved, id: after.found[0].id });
      return `変更しました（${how}）`;
    });

  const remove = (kind: Kind) =>
    run(`${LABEL[kind]}を消す`, async () => {
      const { saved, how, found } = await find(kind);
      const target = found[0];
      if (!target) {
        setRecord(kind, null);
        return 'カレンダーに予定がないため、記録だけ消しました';
      }
      if (kind === 'monthly') {
        // そのままの delete() は1回分しか消えないので「この日以降すべて」を指定する
        await target.getOccurrenceSync({ futureEvents: true }).delete();
      } else {
        await target.delete();
      }
      const left = (await findSaved(saved)).found.length;
      if (left > 0) throw new Error(`消し残りが${left}件あります。もう一度「消す」を押してください`);
      setRecord(kind, null);
      return `消しました（${how}）`;
    });

  const check = (kind: Kind) =>
    run(`${LABEL[kind]}を確認`, async () => {
      const { saved, how, found } = await find(kind);
      if (found.length === 0) throw new Error('予定が見つかりません');
      // 参考：IDで直接取り出せるかも記録する
      let direct = '直接取得：できた';
      try {
        await ExpoCalendarEvent.get(saved.id);
      } catch {
        direct = '直接取得：できない';
      }
      const dates = found.slice(0, 6).map((e) => day(e.startDate));
      return `${how}／${direct}／${found[0].title}／${dates.join('、')}`;
    });

  const button = (title: string, onPress: () => void) => (
    <Pressable
      key={title}
      accessibilityRole="button"
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [styles.button, (pressed || busy) && styles.dim]}
    >
      <Text style={styles.buttonText}>{title}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <StatusBar style="dark" />
      <Text style={styles.title}>サブスク管理（お試し版）</Text>
      <Text>
        {'error' in launch
          ? `保存の準備に失敗：${launch.error}`
          : `初回起動：${launch.first}／起動回数：${launch.count}`}
      </Text>

      <Text style={styles.heading}>1. カレンダーを選ぶ</Text>
      <Text>予定に書いた名前と金額は、Google に同期されます。</Text>
      <Text>選択中：{selected?.name ?? 'なし'}</Text>
      <View style={styles.row}>{button('一覧を表示', showCalendars)}</View>
      {calendars.map((c) => (
        <Pressable
          key={c.id}
          accessibilityRole="button"
          onPress={() => {
            const value = { id: c.id, name: calendarName(c) };
            save('calendar', value);
            setSelected(value);
            log(`成功 カレンダーを選択：${value.name}`);
          }}
          style={styles.item}
        >
          <Text>
            {selected?.id === c.id ? '● ' : '○ '}
            {calendarName(c)}
          </Text>
        </Pressable>
      ))}

      {(['once', 'monthly', 'notify'] as const).map((kind, index) => (
        <View key={kind}>
          <Text style={styles.heading}>
            {index + 2}. {LABEL[kind]}
          </Text>
          <Text>
            {records[kind]
              ? `作成済み（${records[kind].calendarName}）`
              : kind === 'notify'
                ? '作ると約3分後に通知が鳴ります'
                : `通知は${NOTIFY_DAYS}日前の午前9時`}
          </Text>
          <View style={styles.row}>
            {button('作る', () => create(kind))}
            {kind !== 'notify' && button('変える', () => change(kind))}
            {button('確認', () => check(kind))}
            {button('消す', () => remove(kind))}
          </View>
        </View>
      ))}

      <Text style={styles.heading}>結果（新しい順）</Text>
      {logs.map((line, i) => (
        <Text key={logs.length - i} selectable style={line.includes(' 失敗 ') && styles.error}>
          {line}
        </Text>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#fff' },
  content: { padding: 20, paddingTop: 64, paddingBottom: 48, gap: 6 },
  title: { fontSize: 22, fontWeight: 'bold' },
  heading: { fontSize: 17, fontWeight: 'bold', marginTop: 16 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
  button: { backgroundColor: '#1565c0', borderRadius: 8, paddingHorizontal: 18, paddingVertical: 12 },
  buttonText: { color: '#fff', fontWeight: 'bold' },
  dim: { opacity: 0.5 },
  item: { paddingVertical: 10, borderBottomWidth: 1, borderColor: '#ddd' },
  error: { color: '#c62828' },
});
