package dev.posterforge.renderer;

import java.awt.image.BufferedImage;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/**
 * Finds the main colours of an image with k-means clustering.
 * Same algorithm as frontend/js/core/palette.js:
 *   1. sample pixels, 2. pick k starting colours, 3. assign each pixel to the
 *   nearest colour, 4. move colours to the average of their pixels, repeat.
 */
public final class PaletteExtractor {
    private PaletteExtractor() { }

    public static List<String> extract(BufferedImage img, int k, int iterations) {
        List<int[]> pixels = new ArrayList<>();
        int total = img.getWidth() * img.getHeight();
        int step = Math.max(1, total / 4000);
        for (int i = 0; i < total; i += step) {
            int argb = img.getRGB(i % img.getWidth(), i / img.getWidth());
            if ((argb >>> 24) < 128) continue; // skip transparent pixels
            pixels.add(new int[] {(argb >> 16) & 255, (argb >> 8) & 255, argb & 255});
        }
        if (pixels.isEmpty()) return List.of();

        double[][] centers = new double[k][3];
        for (int c = 0; c < k; c++) {
            int[] p = pixels.get((int) (((c + 0.5) * pixels.size()) / k));
            centers[c] = new double[] {p[0], p[1], p[2]};
        }
        int[] counts = new int[k];
        for (int it = 0; it < iterations; it++) {
            double[][] sums = new double[k][3];
            Arrays.fill(counts, 0);
            for (int[] p : pixels) {
                int best = 0;
                double bestD = Double.MAX_VALUE;
                for (int c = 0; c < k; c++) {
                    double d = sq(p[0] - centers[c][0]) + sq(p[1] - centers[c][1]) + sq(p[2] - centers[c][2]);
                    if (d < bestD) { bestD = d; best = c; }
                }
                sums[best][0] += p[0]; sums[best][1] += p[1]; sums[best][2] += p[2];
                counts[best]++;
            }
            for (int c = 0; c < k; c++) {
                if (counts[c] > 0) {
                    centers[c] = new double[] {sums[c][0] / counts[c], sums[c][1] / counts[c], sums[c][2] / counts[c]};
                }
            }
        }

        // Most popular first, skip near-duplicates.
        Integer[] order = new Integer[k];
        for (int i = 0; i < k; i++) order[i] = i;
        final int[] finalCounts = counts;
        Arrays.sort(order, (a, b) -> finalCounts[b] - finalCounts[a]);
        List<double[]> kept = new ArrayList<>();
        List<String> out = new ArrayList<>();
        for (int idx : order) {
            if (counts[idx] == 0) continue;
            double[] c = centers[idx];
            boolean dup = kept.stream().anyMatch(o ->
                    Math.abs(o[0] - c[0]) + Math.abs(o[1] - c[1]) + Math.abs(o[2] - c[2]) < 24);
            if (dup) continue;
            kept.add(c);
            out.add(Colors.toHex((int) Math.round(c[0]), (int) Math.round(c[1]), (int) Math.round(c[2])));
        }
        return out;
    }

    private static double sq(double v) {
        return v * v;
    }
}
