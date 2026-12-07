// GamblingRoom: composes the room each frame from the static layers,
// animated props, seated players, the dealer and table items.
// It reads a "view model" (seats, dealer animation, table items) and never
// touches networking or game rules.
import { EMOTE_DUR } from './seatingView.js';
import { W, H, DEALER_POS, LAMP } from '../render/layout.js';
import { paintBackLayer, paintTableLayer, ASHTRAY_EMBER } from '../render/roomPainter.js';
import {
  drawClockHands, drawCameras, drawCameraLeds, drawLamp, drawLampEmissive, drawBarLamp, drawBarLampEmissive,
  drawNeon, drawExitSign, drawTV, drawCandleFlames, RainWindow, drawSconce, drawSconceEmissive,
} from '../render/props.js';
import { Particles } from '../render/particles.js';

export class GamblingRoom {
  constructor(fonts) {
    this.fonts = fonts;
    this.back = paintBackLayer(fonts);
    this.table = paintTableLayer();
    this.rain = new RainWindow();
    this.particles = new Particles();
    this.smokeAcc = 0;
    // Pluggable drawers for seated characters / dealer / table items.
    this.seating = null;   // SeatingView
    this.dealer = null;    // DealerView
    this.tableItems = null;
    this.smokeDensity = 1;
  }

  update(dt, t) {
    this.rain.update(dt);
    this.particles.update(dt, t);
    this.smokeAcc += dt;
    while (this.smokeAcc > 0.09) {
      this.smokeAcc -= 0.09;
      this.particles.emitSmoke(ASHTRAY_EMBER.x + 1, ASHTRAY_EMBER.y - 1, 1);
      if (this.seating) for (const e of this.seating.smokeEmitters()) if (Math.random() < 0.7) this.particles.emitSmoke(e.x, e.y, 0.8);
    }
    if (this.seating) this.seating.update(dt, t);
    if (this.dealer) this.dealer.update(dt, t);
    if (this.tableItems) this.tableItems.update(dt, t);
    if (this.hand) {
      this.hand.visible = !!(this.seating && this.seating.fpSeated);
      if (this.seating) this.seating.externalHands = this.hand.visible;
      this.hand.update(dt, t);
    }
  }

  draw(L, t, fx) {
    const a = L.albedo.ctx, fg = L.fg.ctx, em = L.emissive.ctx, sm = L.smoke.ctx, sh = L.shadow.ctx;

    // ---------- foreground (everything in front of the back wall)
    if (this.seating) this.seating.drawChairs(fg, t);
    if (this.dealer) this.dealer.drawBody(fg, t);
    if (this.seating) this.seating.drawBodies(fg, t);
    fg.drawImage(this.table, 0, 0, W, H);
    if (this.tableItems) this.tableItems.draw(fg, t);
    if (this.dealer) this.dealer.drawArms(fg, t);
    if (this.seating) this.seating.drawHands(fg, t);
    drawLamp(fg, t, fx);

    // ---------- albedo = back wall + dynamic wall props + foreground
    a.drawImage(this.back, 0, 0, W, H);
    drawClockHands(a, t, fx);
    drawCameras(a, t, fx);
    drawBarLamp(a);
    drawSconce(a);
    a.drawImage(L.fg.canvas, 0, 0, W, H);

    // ---------- emissive: wall lights, occluded by the foreground
    drawNeon(em, this.fonts, fx);
    drawExitSign(em, fx);
    drawTV(em, t, fx);
    drawCandleFlames(em, t, fx);
    drawCameraLeds(em, t, fx);
    drawBarLampEmissive(em, fx);
    drawSconceEmissive(em, fx);
    this.rain.drawEmissive(em, t, fx);
    em.save();
    em.globalCompositeOperation = 'destination-out';
    em.drawImage(L.fg.canvas, 0, 0, W, H);
    em.restore();
    drawLampEmissive(em, t, fx);
    // the lit cigarette in the ashtray
    const ember = 0.6 + 0.4 * Math.sin(t * 2.2);
    em.fillStyle = `rgba(255,110,40,${ember})`;
    em.fillRect(ASHTRAY_EMBER.x, ASHTRAY_EMBER.y - 0.5, 1.5, 1.5);
    if (this.seating) this.seating.drawEmissive(em, t);
    if (this.dealer) this.dealer.drawEmissive(em, t);
    if (this.tableItems) this.tableItems.drawEmissive?.(em, t);
    if (this.tableItems) this.tableItems.drawOverlay?.(L.overlay.ctx, t);
    // your own hands and the cards in them, right in front of you
    if (this.hand && this.hand.visible && this.seating) {
      const e = this.seating.meEmote;
      this.hand.draw(L.overlay.ctx, {
        emote: e ? { ...e, dur: EMOTE_DUR[e.kind] || 1.2 } : null,
        lean: this.seating._meLean || 0,
        light: fx.lamp ?? 1,
      });
    }

    // ---------- the dealer's looming shadow on the wall
    if (this.dealer) {
      sh.save();
      const lx = LAMP.x + fx.lampSway, ly = LAMP.y;
      sh.translate(lx, ly); sh.scale(1.6, 1.35); sh.translate(-lx, -ly);
      sh.globalAlpha = 0.4;
      this.dealer.drawSilhouette(sh, t);
      sh.restore();
      sh.save();
      sh.globalCompositeOperation = 'destination-out';
      sh.drawImage(L.fg.canvas, 0, 0, W, H);
      sh.fillRect(0, 168, W, H - 168);
      sh.restore();
    }

    // ---------- smoke
    this.particles.draw(sm, t, this.smokeDensity);
  }
}
