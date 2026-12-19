import React, { useCallback, useEffect, useState } from 'react';
import { Alert, RefreshControl, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';
import { api } from '../api';
import { useApp } from '../AppContext';
import { useAuth } from '../auth';
import {
  Avatar, BOTTOM_SPACE, Button, Card, Empty, Field, Header, IconButton, MonthCalendar, Panel, ReminderCard, Screen, SectionTitle, Segmented, Sheet,
  dayKey, s,
} from '../components';
import { cardTones, colors, fonts } from '../theme';
import FamilyComposer from '../FamilyComposer';
import ChatList from '../ChatList';
import CommentsSheet from '../CommentsSheet';
import ListScanner from '../ListScanner';
import SwipeRow from '../SwipeRow';

const ROLE = { owner: 'Owner', member: 'Member', guest: 'Guest' };
// The four shared lists. The calendar and the member list open from the buttons at the top.
const TABS = [['tasks', 'Tasks'], ['bills', 'Bills'], ['grocery', 'Grocery'], ['stock', 'In stock']];

function memberName(uid, me, profiles) {
  const p = profiles && profiles[uid];
  const n = p && p.display_name;
  if (uid === me) return n ? `${n} (you)` : 'You';
  return n || `Member ${uid.slice(-4)}`;
}

const ADD_TILES = [
  ['task', 'checkbox', 'Task'], ['bill', 'receipt', 'Bill'], ['grocery', 'basket', 'Grocery'], ['inventory', 'cube', 'In stock'],
];

function ListItem({ r, onToggle, onDelete, note, picking, chosen, onPick, onComment }) {
  const done = r.status === 'done';
  if (picking) {
    // Select mode: tapping the row ticks it for "Move" or "Delete".
    return (
      <TouchableOpacity onPress={() => onPick(r)} activeOpacity={0.8} style={[local.listRow, chosen && { backgroundColor: colors.pinkSoft }]} accessibilityRole="checkbox" accessibilityState={{ checked: chosen }} accessibilityLabel={`Select ${r.title}`}>
        <View style={[local.pick, chosen && { backgroundColor: colors.pink, borderColor: colors.pink }]}>
          {chosen ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
        </View>
        <View style={{ flex: 1 }}>
          <Text style={local.listText}>{r.title}</Text>
          {note ? <Text style={s.muted}>{note}</Text> : null}
        </View>
      </TouchableOpacity>
    );
  }
  return (
    <SwipeRow onDelete={() => onDelete(r)} label={r.title}>
    <View style={local.listRow}>
      <TouchableOpacity onPress={() => onToggle(r)} style={[local.box, done && { backgroundColor: colors.ok, borderColor: colors.ok }]} accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={r.title}>
        {done ? <Ionicons name="checkmark" size={16} color="#FFFFFF" /> : null}
      </TouchableOpacity>
      <View style={{ flex: 1 }}>
        <Text style={[local.listText, done && { textDecorationLine: 'line-through', color: colors.muted }]}>{r.title}</Text>
        {note ? <Text style={s.muted}>{note}</Text> : null}
        {r.extra && r.extra.last_comment ? <Text style={local.lastComment} numberOfLines={1}>"{r.extra.last_comment.text}"</Text> : null}
      </View>
      {onComment ? (
        <TouchableOpacity onPress={() => onComment(r)} style={local.commentBtn} hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }} accessibilityRole="button"
          accessibilityLabel={r.extra && r.extra.comments ? `${r.extra.comments} comments on ${r.title}` : `Comment on ${r.title}`}>
          <Ionicons name={r.extra && r.extra.comments ? 'chatbubble-ellipses' : 'chatbubble-ellipses-outline'} size={20} color={colors.pinkDeep} />
          {r.extra && r.extra.comments ? <Text style={local.commentCount}>{r.extra.comments}</Text> : null}
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity
        onPress={() => Alert.alert(`Delete ${r.title}?`, 'It is removed from the list for everyone in the circle.', [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: () => onDelete(r) },
        ])}
        style={local.trash} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        accessibilityRole="button" accessibilityLabel={`Delete ${r.title}`}
      >
        <Ionicons name="trash-outline" size={20} color={colors.red} />
      </TouchableOpacity>
    </View>
    </SwipeRow>
  );
}

export default function FamilyScreen({ route }) {
  const { reload } = useApp();
  const { user } = useAuth();
  const [families, setFamilies] = useState([]);
  const [items, setItems] = useState([]);
  const [profiles, setProfiles] = useState({}); // uid -> { display_name, photo }
  const [tab, setTab] = useState('tasks');
  const [calOpen, setCalOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  // A tapped chat notification opens the Family tab with { openChat: <circle id>, chatWith: <sender uid for a private chat> }.
  const openChat = route && route.params && route.params.openChat;
  const chatWith = (route && route.params && route.params.chatWith) || '';
  const openAt = route && route.params && route.params.at;
  const [openThread, setOpenThread] = useState(null);
  const [commentsFor, setCommentsFor] = useState(null); // the item whose comments are open
  const openComment = route && route.params && route.params.openComment; // a tapped comment alert: { openComment: <item id> }
  const [wantComment, setWantComment] = useState(null);
  useEffect(() => { if (openComment) setWantComment(openComment); }, [openComment, openAt]);
  useEffect(() => { if (openChat) { setOpenThread({ with: chatWith, at: openAt }); setChatOpen(true); } }, [openChat, chatWith, openAt]);
  const [unread, setUnread] = useState(0); // chat messages from others you have not seen
  const [membersOpen, setMembersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [memberUid, setMemberUid] = useState('');
  const [composer, setComposer] = useState(null); // task | bill | grocery | inventory
  const [scanner, setScanner] = useState(null); // grocery | inventory
  const [scanStart, setScanStart] = useState(null); // camera | library: open it straight away
  const openScanner = (target, start = null) => { setScanStart(start); setScanner(target); };
  const [notice, setNotice] = useState(null);
  const [picked, setPicked] = useState(null); // null, or a Set of selected item ids (select mode)
  const [bulk, setBulk] = useState(false);
  const [selectedDay, setSelectedDay] = useState(dayKey(new Date()));

  const family = families[0]; // MVP: one circle per user
  const me = user.uid;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const fams = await api.families();
      setFamilies(fams);
      setItems(fams[0] ? await api.familyTasks(fams[0].id) : []);
      if (fams[0]) api.familyProfiles(fams[0].id).then(setProfiles).catch(() => {});
    } catch (e) {
      Alert.alert('Could not load your family circle', e.message);
    } finally {
      setLoading(false);
    }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    if (!wantComment) return;
    const hit = items.find((r) => r.id === wantComment);
    if (hit) { setCommentsFor(hit); setWantComment(null); }
  }, [wantComment, items]);

  // Unread chat messages (family chat and private chats): checked when the tab opens and every minute while it is open.
  const fidForChat = families[0] && families[0].id;
  const checkChat = useCallback(async () => {
    if (!fidForChat || chatOpen) return;
    try {
      const list = await api.chatList(fidForChat);
      setUnread(list.reduce((n, r) => n + (r.unread || 0), 0));
    } catch {}
  }, [fidForChat, chatOpen]);
  useFocusEffect(useCallback(() => {
    checkChat();
    const t = setInterval(checkChat, 60000);
    return () => clearInterval(t);
  }, [checkChat]));

  // Who is online right now (green dot): asked when the tab opens and every 30 seconds while it is open.
  const [online, setOnline] = useState({});
  const checkOnline = useCallback(async () => {
    if (!fidForChat) return;
    try { setOnline(await api.familyOnline(fidForChat)); } catch {}
  }, [fidForChat]);
  useFocusEffect(useCallback(() => {
    checkOnline();
    const t = setInterval(checkOnline, 30000);
    return () => clearInterval(t);
  }, [checkOnline]));
  const isOnline = (uid) => uid !== me && !!online[uid];

  const after = () => { load(); reload(); };
  const fail = (e) => Alert.alert('Something went wrong', e.message);

  const create = async () => {
    if (!name.trim()) return;
    try { await api.createFamily(name.trim()); setName(''); load(); } catch (e) { fail(e); }
  };
  const addMember = async () => {
    if (!memberUid.trim()) return;
    try { await api.addMember(family.id, memberUid.trim()); setMemberUid(''); load(); } catch (e) { fail(e); }
  };
  const share = async (fields) => {
    try { await api.createReminder({ visibility: 'shared', family_id: family.id, source: 'manual', ...fields }); after(); return true; } catch (e) { fail(e); return false; }
  };
  const flash = (text) => { setNotice(text); setTimeout(() => setNotice(null), 2600); };
  const toggle = async (r) => {
    const { category, status, title } = r;
    try {
      await api.updateReminder(r.id, { status: status === 'done' ? 'pending' : 'done' });
      // The server moves bought groceries to In stock, and items that ran out back to Groceries.
      if (category === 'grocery' && status !== 'done') flash(`${title} moved to In stock`);
      if (category === 'inventory' && status !== 'done') flash(`${title} is back on the shopping list`);
      after();
    } catch (e) { fail(e); }
  };
  const addScanned = async (target, list) => {
    let n = 0;
    for (const it of list) {
      try {
        await api.createReminder({ visibility: 'shared', family_id: family.id, source: 'scan', title: it.quantity ? `${it.name} ${it.quantity}` : it.name, category: target, extra: it.quantity ? { quantity: it.quantity } : {} });
        n += 1;
      } catch {}
    }
    after();
    flash(`${n} ${n === 1 ? 'item' : 'items'} added to ${target === 'grocery' ? 'Groceries' : 'In stock'}`);
  };
  // ------------------------------------------------ select all: move or delete many
  const pickOne = (r) => setPicked((prev) => {
    const next = new Set(prev || []);
    if (next.has(r.id)) next.delete(r.id); else next.add(r.id);
    return next;
  });
  const moveMany = async (list, toStock) => {
    setBulk(true);
    let n = 0;
    for (const r of list) {
      try { await api.updateReminder(r.id, { status: 'done' }); n += 1; } catch {} // the server moves each one across
    }
    setBulk(false); setPicked(null);
    flash(`${n} ${n === 1 ? 'item' : 'items'} moved to ${toStock ? 'In stock' : 'the shopping list'}`);
    after();
  };
  const deleteMany = (list) => Alert.alert(
    `Delete ${list.length} ${list.length === 1 ? 'item' : 'items'}?`,
    'They are removed from the list for everyone in the circle.',
    [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        setBulk(true);
        let n = 0;
        for (const r of list) { try { await api.deleteReminder(r.id); n += 1; } catch {} }
        setBulk(false); setPicked(null);
        flash(`Deleted ${n} ${n === 1 ? 'item' : 'items'}`);
        after();
      } },
    ],
  );

  const remove = async (r) => {
    try { await api.deleteReminder(r.id); flash(`Deleted ${r.title}`); after(); } catch (e) { fail(e); after(); }
  };

  // ------------------------------------------------------------ no circle yet
  if (!family) {
    return (
      <Screen>
        <ScrollView contentContainerStyle={local.content} keyboardShouldPersistTaps="handled">
          <Header title="Family" subtitle="Share tasks, bills, groceries and a calendar with people you trust. Everything else stays private." />
          <View style={local.body}>
            <Card>
              <Field label="Name your circle" value={name} onChangeText={setName} placeholder="Home" />
              <Button icon="people-outline" title="Create circle" onPress={create} />
            </Card>
            <Card>
              <Text style={local.cardLabel}>Joining someone else's circle?</Text>
              <Text selectable style={local.id}>{me}</Text>
              <Text style={s.muted}>Press and hold your ID to copy it, and send it to the owner. They add you from their Members page.</Text>
            </Card>
          </View>
        </ScrollView>
      </Screen>
    );
  }

  const memberIds = Object.keys(family.members);
  const isOwner = family.members[me] === 'owner';
  const open = items.filter((r) => r.status !== 'done');
  const tasks = items.filter((r) => ['task', 'event', 'appointment', 'other'].includes(r.category));
  const bills = items.filter((r) => ['bill', 'subscription'].includes(r.category));
  const grocery = items.filter((r) => r.category === 'grocery');
  const stock = items.filter((r) => r.category === 'inventory');
  const dated = items.filter((r) => r.due_at);
  const dayItems = dated.filter((r) => dayKey(new Date(r.due_at)) === selectedDay);
  const nameOf = (uid) => (uid ? memberName(uid, me, profiles) : null);
  const myTasks = open.filter((r) => r.assignee === me);
  const people = memberIds.map((uid, i) => ({
    uid, me: uid === me, name: memberName(uid, me, profiles), photo: profiles[uid] && profiles[uid].photo,
    color: uid === me ? colors.pink : cardTones[(i + 1) % cardTones.length].bg,
  }));

  const count = {
    tasks: tasks.filter((r) => r.status !== 'done').length,
    bills: bills.filter((r) => r.status !== 'done').length,
    grocery: grocery.filter((r) => r.status !== 'done').length,
    stock: stock.length,
  };
  const list = { tasks, bills }[tab];
  const forYou = myTasks.length ? `${myTasks.length} ${myTasks.length === 1 ? 'task is' : 'tasks are'} for you.` : 'Shared items show on everyone\'s timeline.';

  return (
    <Screen>
      <ScrollView
        contentContainerStyle={local.content}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={loading} onRefresh={load} tintColor={colors.pink} />}
      >
        <Header
          title={family.name}
          subtitle={`${memberIds.length} ${memberIds.length === 1 ? 'person' : 'people'}. ${forYou}`}
          right={(
            <View style={{ flexDirection: 'row' }}>
              <View style={{ marginRight: 10 }}>
                <IconButton icon="chatbubbles-outline" label={unread ? `Chats, ${unread} new` : 'Chats'} onPress={() => { setOpenThread(null); setChatOpen(true); }} />
                {unread ? <View style={local.chatBadge} pointerEvents="none"><Text style={local.chatBadgeText}>{unread > 99 ? '99+' : unread}</Text></View> : null}
              </View>
              <IconButton icon="calendar-outline" label="Shared calendar" onPress={() => setCalOpen(true)} style={{ marginRight: 10 }} />
              <IconButton icon="people-outline" label="Members" onPress={() => setMembersOpen(true)} />
            </View>
          )}
        />

        <View style={local.body}>
          {/* Who is in the circle. Tap to see roles, your ID, or add someone. */}
          <TouchableOpacity onPress={() => setMembersOpen(true)} activeOpacity={0.85} style={local.faces} accessibilityRole="button" accessibilityLabel={`Members: ${people.map((p) => p.name).join(', ')}`}>
            {people.map((p) => (
              <View key={p.uid} style={local.face}>
                <View>
                  <Avatar name={(profiles[p.uid] && profiles[p.uid].display_name) || (p.me ? 'You' : p.uid.slice(-2).toUpperCase())} photo={p.photo} size={50} color={p.me ? colors.pink : colors.lavender} style={local.avatarRing} />
                  {isOnline(p.uid) ? <OnlineDot size={15} /> : null}
                </View>
                <Text style={local.faceName} numberOfLines={1}>{p.me ? 'You' : p.name}</Text>
                {isOnline(p.uid) ? <Text style={local.onlineText}>Online</Text> : null}
              </View>
            ))}
          </TouchableOpacity>

          <View style={local.tiles}>
            {ADD_TILES.map(([k, icon, label]) => (
              <TouchableOpacity key={k} style={local.tile} onPress={() => setComposer(k)} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Add ${label}`}>
                <View style={local.tileIcon}><Ionicons name={icon} size={19} color="#FFFFFF" /></View>
                <Text style={local.tileText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <Segmented
          items={TABS.map(([key, label]) => [key, count[key] ? `${label} ${count[key]}` : label])}
          value={tab}
          onChange={(t) => { setTab(t); setPicked(null); }}
          style={{ marginHorizontal: 20, marginTop: 20, marginBottom: 14 }}
        />

        <View style={local.body}>
          {tab === 'tasks' || tab === 'bills' ? (
            list.length === 0 ? (
              <Panel><Empty icon={tab === 'tasks' ? 'checkbox-outline' : 'receipt-outline'} text={tab === 'tasks' ? 'No shared tasks yet. Tap Task above to add one.' : 'No household bills yet. Tap Bill above to add one.'} /></Panel>
            ) : (
              <Panel>{list.map((r) => <ReminderCard key={r.id} r={r} onDone={toggle} assigneeName={nameOf(r.assignee)} onComment={setCommentsFor} />)}</Panel>
            )
          ) : null}

          {tab === 'grocery' || tab === 'stock' ? (
            <>
              {/* Camera first: scan a handwritten list or a shop bill into this list. */}
              <View style={local.scanCard}>
                <View style={local.scanIcon}><Ionicons name="camera" size={24} color="#FFFFFF" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={local.scanTitle}>{tab === 'grocery' ? 'Scan a shopping list' : 'Scan a shop bill'}</Text>
                  <Text style={local.scanSub}>{tab === 'grocery' ? 'Handwritten list or a bill. Check the items, then add.' : 'Everything you bought goes into In stock.'}</Text>
                </View>
              </View>
              <View style={local.scanRow}>
                <TouchableOpacity onPress={() => openScanner(tab === 'grocery' ? 'grocery' : 'inventory', 'camera')} style={[local.scanBtn, { marginRight: 8 }]} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Take a photo to scan into ${tab === 'grocery' ? 'Grocery' : 'In stock'}`}>
                  <Ionicons name="camera-outline" size={19} color="#FFFFFF" />
                  <Text style={local.scanText}>Take a photo</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => openScanner(tab === 'grocery' ? 'grocery' : 'inventory', 'library')} style={[local.scanBtn, local.scanBtnSoft]} activeOpacity={0.85} accessibilityRole="button" accessibilityLabel={`Choose a photo to scan into ${tab === 'grocery' ? 'Grocery' : 'In stock'}`}>
                  <Ionicons name="images-outline" size={19} color={colors.pinkDeep} />
                  <Text style={[local.scanText, { color: colors.pinkDeep }]}>From gallery</Text>
                </TouchableOpacity>
              </View>
              <Text style={[s.muted, local.listHint]}>
                {tab === 'grocery'
                  ? 'Tick an item once it is bought. It moves to In stock. Tap the bin or swipe right to delete.'
                  : 'Tick an item when it runs out. It goes back on the shopping list. Tap the bin or swipe right to delete.'}
              </Text>
              {(tab === 'grocery' ? grocery : stock).length ? (() => {
                const all = tab === 'grocery' ? grocery : stock;
                const sel = all.filter((r) => picked && picked.has(r.id));
                const allOn = picked && sel.length === all.length;
                return picked ? (
                  <View style={local.selBox}>
                    <View style={local.selHead}>
                      <TouchableOpacity onPress={() => setPicked(allOn ? new Set() : new Set(all.map((r) => r.id)))} style={local.selAll} accessibilityRole="button" accessibilityLabel={allOn ? 'Unselect all' : 'Select all'}>
                        <Ionicons name={allOn ? 'checkbox' : 'square-outline'} size={20} color={colors.pinkDeep} />
                        <Text style={local.selAllText}>{allOn ? 'Unselect all' : 'Select all'}</Text>
                      </TouchableOpacity>
                      <Text style={local.selCount}>{sel.length} selected</Text>
                      <TouchableOpacity onPress={() => setPicked(null)} style={local.selCancel} accessibilityRole="button" accessibilityLabel="Cancel selecting">
                        <Text style={local.selCancelText}>Cancel</Text>
                      </TouchableOpacity>
                    </View>
                    <View style={local.selActions}>
                      <TouchableOpacity disabled={!sel.length || bulk} onPress={() => moveMany(sel, tab === 'grocery')} style={[local.selBtn, { backgroundColor: colors.pink }, (!sel.length || bulk) && { opacity: 0.45 }]} accessibilityRole="button" accessibilityLabel={tab === 'grocery' ? 'Move selected to In stock' : 'Move selected to the shopping list'}>
                        <Ionicons name={tab === 'grocery' ? 'cube-outline' : 'basket-outline'} size={18} color="#FFFFFF" />
                        <Text style={local.selBtnText}>{bulk ? 'Working...' : `${allOn ? 'Move all' : `Move ${sel.length}`} to ${tab === 'grocery' ? 'In stock' : 'Grocery'}`}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity disabled={!sel.length || bulk} onPress={() => deleteMany(sel)} style={[local.selBtn, { backgroundColor: colors.red, marginLeft: 8, flex: 0.75 }, (!sel.length || bulk) && { opacity: 0.45 }]} accessibilityRole="button" accessibilityLabel="Delete selected">
                        <Ionicons name="trash-outline" size={18} color="#FFFFFF" />
                        <Text style={local.selBtnText}>{allOn ? 'Delete all' : `Delete ${sel.length}`}</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity onPress={() => setPicked(new Set(all.map((r) => r.id)))} style={local.selOpen} accessibilityRole="button" accessibilityLabel="Select all">
                    <Ionicons name="checkbox-outline" size={18} color={colors.pinkDeep} />
                    <Text style={local.selAllText}>Select all</Text>
                  </TouchableOpacity>
                );
              })() : null}
              {(tab === 'grocery' ? grocery : stock).length === 0 ? (
                <Panel><Empty icon={tab === 'grocery' ? 'basket-outline' : 'cube-outline'} text={tab === 'grocery' ? 'The shopping list is empty.' : 'Nothing listed yet.'} /></Panel>
              ) : tab === 'grocery' ? (
                <Panel>{[...grocery].sort((a, b) => (a.status === 'done') - (b.status === 'done')).map((r) => <ListItem key={r.id} r={r} onToggle={toggle} onDelete={remove} note={nameOf(r.assignee) ? `For ${nameOf(r.assignee)}` : null} picking={!!picked} chosen={!!picked && picked.has(r.id)} onPick={pickOne} onComment={setCommentsFor} />)}</Panel>
              ) : (
                <Panel>{stock.map((r) => <ListItem key={r.id} r={r} onToggle={toggle} onDelete={remove} note={nameOf(r.assignee) ? `Looked after by ${nameOf(r.assignee)}` : null} picking={!!picked} chosen={!!picked && picked.has(r.id)} onPick={pickOne} onComment={setCommentsFor} />)}</Panel>
              )}
              {tab === 'grocery' && grocery.some((r) => r.status === 'done') ? (
                <Button small kind="ghost" title="Clear bought items" onPress={async () => { for (const r of grocery.filter((x) => x.status === 'done')) { try { await api.deleteReminder(r.id); } catch {} } after(); }} style={{ alignSelf: 'center', marginTop: 12 }} />
              ) : null}
            </>
          ) : null}
        </View>
      </ScrollView>
      {notice ? (
        <View style={local.notice} pointerEvents="none" accessibilityLiveRegion="polite">
          <Ionicons name="checkmark-circle" size={20} color={colors.ok} />
          <Text style={local.noticeText}>{notice}</Text>
        </View>
      ) : null}

      {/* ---------------------------------------------------- shared calendar */}
      <CommentsSheet item={commentsFor} me={me} people={people} onClose={() => setCommentsFor(null)} onChanged={load} />
      <ChatList visible={chatOpen} family={family} me={me} people={people} open={openThread} onUnread={setUnread}
        onClose={() => { setChatOpen(false); setOpenThread(null); checkChat(); }} />
      <Sheet visible={calOpen} onClose={() => setCalOpen(false)} title="Shared calendar">
        <MonthCalendar marked={new Set(dated.filter((r) => r.status !== 'done').map((r) => dayKey(new Date(r.due_at))))} selected={selectedDay} onSelect={setSelectedDay} mark="dot" />
        <SectionTitle count={dayItems.length || undefined}>{new Date(selectedDay + 'T00:00:00').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</SectionTitle>
        {dayItems.length === 0 ? (
          <Panel><Empty icon="calendar-clear-outline" text="Nothing shared on this day." /></Panel>
        ) : (
          <Panel>{dayItems.map((r) => <ReminderCard key={r.id} r={r} onDone={toggle} assigneeName={nameOf(r.assignee)} onComment={setCommentsFor} />)}</Panel>
        )}
      </Sheet>

      {/* ------------------------------------------------------------ members */}
      <Sheet visible={membersOpen} onClose={() => setMembersOpen(false)} title="Members">
        <Panel inset={70}>
          {memberIds.map((uid) => (
            <View key={uid} style={local.memberRow}>
              <View style={{ marginRight: 14 }}>
                <Avatar name={memberName(uid, me, profiles)} photo={profiles[uid] && profiles[uid].photo} size={40} color={uid === me ? colors.pink : colors.lavender} />
                {isOnline(uid) ? <OnlineDot size={13} /> : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={local.memberName}>{memberName(uid, me, profiles)}</Text>
                <Text style={s.muted}>{ROLE[family.members[uid]] || family.members[uid]}{isOnline(uid) ? '  ·  Online now' : ''}</Text>
              </View>
            </View>
          ))}
        </Panel>
        <Card style={{ marginTop: 14 }}>
          <Text style={local.cardLabel}>Your ID</Text>
          <Text selectable style={local.id}>{me}</Text>
          <Text style={s.muted}>Press and hold to copy. Someone who owns a circle adds you with this ID.</Text>
        </Card>
        {isOwner ? (
          <Card>
            <Field label="Add someone by their ID" value={memberUid} onChangeText={setMemberUid} placeholder="Paste the ID they sent you" autoCapitalize="none" />
            <Button kind="soft" icon="person-add-outline" title="Add to circle" onPress={addMember} />
          </Card>
        ) : null}
      </Sheet>

      <FamilyComposer
        visible={!!composer}
        kind={composer || 'task'}
        members={people}
        onSubmit={(fields) => share(fields)}
        onScan={(k) => { setComposer(null); setTab(k === 'grocery' ? 'grocery' : 'stock'); openScanner(k, 'camera'); }}
        onClose={(saved) => {
          const k = composer;
          setComposer(null);
          if (saved) setTab(k === 'task' ? 'tasks' : k === 'bill' ? 'bills' : k === 'grocery' ? 'grocery' : 'stock');
        }}
      />
      <ListScanner visible={!!scanner} target={scanner || 'grocery'} start={scanStart} onClose={() => { setScanner(null); setScanStart(null); }} onAdd={(list) => addScanned(scanner, list)} />
    </Screen>
  );
}

const local = StyleSheet.create({
  chatBadge: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10, backgroundColor: colors.red, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 5, borderWidth: 2, borderColor: colors.paper },
  chatBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '800' },
  content: { paddingBottom: BOTTOM_SPACE },
  body: { paddingHorizontal: 20 },
  cardLabel: { fontSize: 13, fontWeight: '600', color: colors.inkSoft, marginBottom: 6 },
  id: { fontSize: 14, fontWeight: '600', color: colors.ink, backgroundColor: colors.tintQuiet, borderRadius: 12, padding: 10, marginBottom: 8, overflow: 'hidden' },
  faces: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 2, marginBottom: 8 },
  face: { alignItems: 'center', marginRight: 16, marginBottom: 6 },
  avatarRing: { borderWidth: 3, borderColor: colors.edge },
  onlineText: { fontSize: 11.5, fontWeight: '700', color: colors.ok, marginTop: 1 },
  faceName: { fontSize: 13, fontWeight: '700', color: colors.ink, marginTop: 4, maxWidth: 76, textAlign: 'center' },
  scanCard: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  scanIcon: { width: 48, height: 48, borderRadius: 24, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginRight: 12 },
  scanTitle: { fontSize: 16, fontWeight: '800', color: colors.ink },
  scanSub: { fontSize: 13, color: colors.muted, marginTop: 2, lineHeight: 18 },
  scanRow: { flexDirection: 'row', marginTop: 12 },
  scanBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: colors.pink, borderRadius: 999, paddingVertical: 12 },
  scanBtnSoft: { backgroundColor: colors.pinkSoft },
  scanText: { fontSize: 15, fontWeight: '700', color: '#FFFFFF', marginLeft: 8 },
  listHint: { marginTop: 14, marginBottom: 12 },
  pick: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  selOpen: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', backgroundColor: colors.pinkSoft, borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8, marginBottom: 10 },
  selBox: { backgroundColor: colors.surface, borderRadius: 20, padding: 12, marginBottom: 10 },
  selHead: { flexDirection: 'row', alignItems: 'center' },
  selAll: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  selAllText: { fontSize: 14, fontWeight: '700', color: colors.pinkDeep, marginLeft: 6 },
  selCount: { flex: 1, textAlign: 'center', fontSize: 13, color: colors.muted },
  selCancel: { paddingHorizontal: 8, paddingVertical: 6 },
  selCancelText: { fontSize: 14, fontWeight: '700', color: colors.ink },
  selActions: { flexDirection: 'row', marginTop: 10 },
  selBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', borderRadius: 999, paddingVertical: 11, paddingHorizontal: 8 },
  selBtnText: { fontSize: 14, fontWeight: '700', color: '#FFFFFF', marginLeft: 6 },
  commentBtn: { flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: 8, borderRadius: 20, backgroundColor: colors.pinkSoft, marginLeft: 8 },
  commentCount: { fontSize: 13, fontWeight: '800', color: colors.pinkDeep, marginLeft: 4 },
  lastComment: { fontSize: 12.5, color: colors.muted, fontStyle: 'italic', marginTop: 3 },
  trash: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  tiles: { flexDirection: 'row', marginHorizontal: -5 },
  tile: { flex: 1, backgroundColor: colors.surface, borderRadius: 22, paddingVertical: 14, alignItems: 'center', marginHorizontal: 5 },
  tileIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center', marginBottom: 8 },
  tileText: { fontSize: 13, fontWeight: '700', color: colors.ink },
  notice: {
    position: 'absolute', left: 20, right: 20, bottom: 104, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderRadius: 18,
    paddingVertical: 12, paddingHorizontal: 14, shadowColor: '#000', shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  noticeText: { marginLeft: 10, fontSize: 14, fontWeight: '700', color: colors.ink, flex: 1 },
  listRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, paddingHorizontal: 16 },
  box: { width: 26, height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.lineStrong, alignItems: 'center', justifyContent: 'center', marginRight: 14 },
  listText: { fontSize: 16, color: colors.ink },
  memberRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 12, paddingHorizontal: 16 },
  memberName: { fontSize: 15, fontWeight: '700', color: colors.ink },
});

/** The small green "online" dot on a member's picture. */
function OnlineDot({ size = 14 }) {
  return (
    <View accessibilityLabel="Online" style={{
      position: 'absolute', right: 0, bottom: 0, width: size, height: size, borderRadius: size / 2,
      backgroundColor: '#22C55E', borderWidth: 2.5, borderColor: colors.paper,
    }} />
  );
}
