import {
  ASPECT_RATIO,
  MAX_TILE_WIDTH,
  moveItem,
  planSplit,
  postNumber,
  postingOrder,
  removeAt,
  tileFileName,
} from '@/components/tools/instagram-grid-planner/grid';

describe('instagram grid planner', () => {
  describe('ordering', () => {
    it('moves an item and leaves the input alone', () => {
      const list = ['a', 'b', 'c', 'd'];
      expect(moveItem(list, 0, 2)).toEqual(['b', 'c', 'a', 'd']);
      expect(moveItem(list, 3, 0)).toEqual(['d', 'a', 'b', 'c']);
      expect(list).toEqual(['a', 'b', 'c', 'd']);
    });

    it('clamps moves past either end', () => {
      expect(moveItem(['a', 'b'], 1, 5)).toEqual(['a', 'b']);
      expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b']);
      expect(moveItem(['a', 'b'], 7, 0)).toEqual(['a', 'b']);
    });

    it('removes by index', () => {
      expect(removeAt(['a', 'b', 'c'], 1)).toEqual(['a', 'c']);
    });

    it('posts the top-left tile last', () => {
      expect(postingOrder(['newest', 'middle', 'oldest'])).toEqual(['oldest', 'middle', 'newest']);
      expect(postNumber(0, 3)).toBe(3);
      expect(postNumber(2, 3)).toBe(1);
    });
  });

  describe('split geometry', () => {
    it('cuts nine 3:4 tiles from a centred block that fits the image', () => {
      const plan = planSplit(3000, 3000, 3, '3:4');
      // Three 3:4 tiles across and three down is a 3:4 block: full height, 2,250 wide.
      expect(plan.crop.sh).toBe(3000);
      expect(plan.crop.sw).toBe(2250);
      expect(plan.crop.sx).toBe(375);
      expect(plan.tiles).toHaveLength(9);
      for (const tile of plan.tiles) {
        expect(tile.sw / tile.sh).toBeCloseTo(ASPECT_RATIO['3:4'], 2);
        expect(tile.sx + tile.sw).toBeLessThanOrEqual(3000);
        expect(tile.sy + tile.sh).toBeLessThanOrEqual(3000);
      }
    });

    it('lays tiles edge to edge with no overlap', () => {
      const plan = planSplit(1999, 1333, 1, '1:1');
      const [a, b, c] = plan.tiles;
      expect(b.sx).toBe(a.sx + a.sw);
      expect(c.sx).toBe(b.sx + b.sw);
      expect(a.sw).toBe(a.sh);
    });

    it('numbers tiles in posting order, bottom-right first', () => {
      const plan = planSplit(900, 1200, 3, '3:4');
      expect(plan.tiles[0].post).toBe(9);
      expect(plan.tiles[8].post).toBe(1);
      expect(plan.tiles.map((t) => t.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    });

    it('caps output width and keeps the shape', () => {
      const plan = planSplit(9000, 12000, 3, '4:5');
      expect(plan.outWidth).toBeLessThanOrEqual(MAX_TILE_WIDTH);
      expect(plan.outWidth / plan.outHeight).toBeCloseTo(ASPECT_RATIO['4:5'], 2);
    });

    it('handles a wide panorama for a single row', () => {
      const plan = planSplit(6000, 1000, 1, '3:4');
      expect(plan.crop.sh).toBe(1000);
      expect(plan.tiles.every((t) => t.sh === 1000)).toBe(true);
      expect(plan.crop.sw).toBe(plan.tiles[0].sw * 3);
    });
  });

  it('names tiles so a sorted folder is the posting order', () => {
    expect(tileFileName('My Photo.final.JPG', 3)).toBe('My-Photo-final-tile-03.png');
    expect(tileFileName('.png', 1)).toBe('image-tile-01.png');
  });
});
