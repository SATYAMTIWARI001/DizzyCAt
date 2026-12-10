/**
 * PixelPaw — Pet, Time, Fun & Help Voice/Command Actions
 */

const LOCAL_JOKES = [
  'Why did the cat sit on the computer? To keep an eye on the mouse!',
  'What do you call a pile of kittens? A meowntain.',
  'Why was the cat so good at debugging? It always caught every little bug on screen.',
  'How do cats end a phone call? Have a purr-fect day!',
  'Why did the developer adopt a desktop cat? Better pair-purrogramming.',
  'What is a cat’s favorite keyboard shortcut? Command-Paws!',
];

const SEASONAL_OUTFITS = {
  winter: {
    head: { id: 'beanie', color: '#457b9d' },
    face: null,
    neck: { id: 'scarf', color: '#e63946' },
    back: null,
  },
  birthday: {
    head: { id: 'party_hat', color: '#ff5d8f' },
    face: { id: 'glasses', color: '#2b2d42' },
    neck: { id: 'bow_tie', color: '#8338ec' },
    back: null,
  },
  halloween: {
    head: { id: 'wizard_hat', color: '#4c3591' },
    face: null,
    neck: null,
    back: { id: 'cape', color: '#2b193d' },
  },
  santa: {
    head: { id: 'santa_hat', color: '#d92b3a' },
    face: null,
    neck: { id: 'collar_bell', color: '#2a9d8f' },
    back: null,
  },
};

function handleTimeAndPetActions(intent, slots, ctx) {
  const { store, windows, tts, broadcastAll } = ctx;
  const state = store.get();

  switch (intent) {
    case 'time.now': {
      const now = new Date();
      const hour12 = !state.time?.format24h;
      const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', hour12 });
      windows.broadcastToActiveOverlay('overlay:action', { type: 'show-time' });
      return { ok: true, speech: `It is ${timeStr}.`, bubble: timeStr };
    }

    case 'time.date': {
      const now = new Date();
      const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
      return { ok: true, speech: `Today is ${dateStr}.`, bubble: dateStr };
    }

    case 'pet.stop_talking': {
      tts?.stop();
      return { ok: true, silent: true, speech: '', bubble: 'Quiet mode.' };
    }

    case 'pet.size_set': {
      const petType = state.petType || 'cat';
      const prevSize = state.sizes?.[petType] ?? 100;
      const nextSize =
        slots.size !== undefined
          ? Math.max(50, Math.min(300, Math.round(slots.size)))
          : Math.max(50, Math.min(300, prevSize + (slots.delta || 25)));
      store.update({ sizes: { [petType]: nextSize } });
      broadcastAll();
      return {
        ok: true,
        speech: `Meow! Size set to ${nextSize} percent.`,
        undoAction: { type: 'pet.size', petType, size: prevSize },
      };
    }

    case 'pet.outfit_wear': {
      const prevOutfits = JSON.parse(JSON.stringify(state.outfits || {}));
      if (slots.clearAll) {
        store.update({ outfits: { head: null, face: null, neck: null, back: null } });
        broadcastAll();
        return { ok: true, speech: 'Outfits cleared!', undoAction: { type: 'pet.outfits', outfits: prevOutfits } };
      }
      if (slots.preset && SEASONAL_OUTFITS[slots.preset]) {
        store.update({ outfits: SEASONAL_OUTFITS[slots.preset] });
        broadcastAll();
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
        return { ok: true, speech: `Looking cozy in my ${slots.preset} outfit!`, undoAction: { type: 'pet.outfits', outfits: prevOutfits } };
      }
      if (slots.outfit) {
        store.update({ outfits: { [slots.outfit.slot]: { id: slots.outfit.id, color: '#e63946' } } });
        broadcastAll();
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
        return { ok: true, speech: 'How do I look?', undoAction: { type: 'pet.outfits', outfits: prevOutfits } };
      }
      return { ok: false, speech: 'I am not sure which outfit that is.' };
    }

    case 'pet.outfit_remove': {
      const prevOutfits = JSON.parse(JSON.stringify(state.outfits || {}));
      if (slots.clearAll) {
        store.update({ outfits: { head: null, face: null, neck: null, back: null } });
      } else if (slots.slot) {
        store.update({ outfits: { [slots.slot]: null } });
      }
      broadcastAll();
      return { ok: true, speech: 'Taken off!', undoAction: { type: 'pet.outfits', outfits: prevOutfits } };
    }

    case 'pet.fur': {
      const prevFur = state.furPattern || 'orange_tabby';
      store.update({ furPattern: slots.furPattern });
      broadcastAll();
      return {
        ok: true,
        speech: `Fur changed to ${slots.furPattern.replace(/_/g, ' ')}.`,
        undoAction: { type: 'pet.fur', furPattern: prevFur },
      };
    }

    case 'pet.switch': {
      const prevPet = state.petType || 'cat';
      store.update({ petType: slots.petType });
      broadcastAll();
      return {
        ok: true,
        speech: `Switched companion to ${slots.petType}!`,
        undoAction: { type: 'pet.switch', petType: prevPet },
      };
    }

    case 'pet.state': {
      const act = slots.action;
      if (act === 'sleep') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'sleep' });
        return { ok: true, speech: 'Purr... taking a catnap.' };
      }
      if (act === 'wake') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'wake' });
        return { ok: true, speech: 'Good morning! Stretched and ready.' };
      }
      if (act === 'stay') {
        store.update({ behavior: { stayInOneSpot: true } });
        broadcastAll();
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'sit' });
        return { ok: true, speech: 'Sitting right here!' };
      }
      if (act === 'roam') {
        store.update({ behavior: { roaming: true, stayInOneSpot: false } });
        broadcastAll();
        return { ok: true, speech: 'Off to explore the screen!' };
      }
      if (act === 'corner') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'corner_sit' });
        return { ok: true, speech: 'Heading to the corner!' };
      }
      if (act === 'hide') {
        store.update({ petEnabled: false });
        windows.syncOverlays();
        broadcastAll();
        return { ok: true, speech: 'Hiding for now. Say show yourself to bring me back.' };
      }
      if (act === 'show') {
        store.update({ petEnabled: true });
        windows.syncOverlays();
        broadcastAll();
        return { ok: true, speech: 'Ta-da! I am back!' };
      }
      if (act === 'jump') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'jump' });
        return { ok: true, speech: 'Wheee!' };
      }
      if (act === 'panel') {
        windows.createOrShowPanel();
        return { ok: true, speech: 'Opening the Control Panel.' };
      }
      return { ok: false, speech: 'Unknown pet action.' };
    }

    case 'pet.fun': {
      if (slots.kind === 'joke') {
        const joke = LOCAL_JOKES[Math.floor(Math.random() * LOCAL_JOKES.length)];
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
        return { ok: true, speech: joke };
      }
      if (slots.kind === 'purr') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'happy' });
        return { ok: true, speech: 'Purrrrr... so cozy!' };
      }
      if (slots.kind === 'meow') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'meow' });
        return { ok: true, speech: 'Meow meow!' };
      }
      if (slots.kind === 'trick') {
        windows.broadcastToActiveOverlay('overlay:action', { type: 'play-anim', name: 'jump' });
        return { ok: true, speech: 'Ta-da! Look at that leap!' };
      }
      return { ok: false, speech: 'Meow?' };
    }

    case 'voice.help': {
      return {
        ok: true,
        speech:
          'You can ask me the time, set timers, add calendar events, customize my size or outfits, open or close apps, adjust volume or brightness, control music, take screenshots, or check battery and Wi-Fi.',
      };
    }

    default:
      return null;
  }
}

module.exports = { handleTimeAndPetActions, LOCAL_JOKES };
