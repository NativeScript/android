#ifndef HEAPGROWTHPOLICY_H_
#define HEAPGROWTHPOLICY_H_

#include <algorithm>
#include <cmath>
#include <cstddef>

/*
 * How far the main isolate's old-generation limit may grow when V8 reports it
 * is near the limit. Pure arithmetic so it can be tested off-device; the iOS
 * runtime applies the same rule to its own memory signals, and the two have to
 * keep agreeing on what an app's heapGrowth settings mean.
 */
namespace tns::heap_growth {

// Each grow adds at most this fraction of the current limit, so the limit
// rises in steps the memory signals are re-read between.
constexpr double kStepFraction = 0.25;
// A grant smaller than this fraction of a step only buys a few more
// ineffective mark-compacts before the same abort.
constexpr double kMinimumGrantOfStep = 0.25;

struct Inputs {
    size_t currentLimit;
    // What the process already uses.
    size_t footprint;
    // What the system can still give the process before it starts killing.
    size_t available;
    // Physical memory; 0 when unknown.
    size_t physical;
    // The share of the budget (footprint + available, at most physical) kept
    // free for native memory and the rest of the system.
    double reserveFraction;
    // The highest limit to hand out; 0 for none.
    size_t ceiling;
};

/*
 * The limit to hand back to V8: larger than currentLimit to grow, or
 * currentLimit itself to refuse.
 */
inline size_t NextHeapLimit(const Inputs& in) {
    // NaN keeps everything in reserve.
    const double reserveFraction =
        std::isnan(in.reserveFraction) ? 1.0 : std::clamp(in.reserveFraction, 0.0, 1.0);

    // In doubles: footprint + available can exceed size_t on a 32-bit ABI.
    double budget = static_cast<double>(in.footprint) + static_cast<double>(in.available);
    if (in.physical > 0) {
        budget = std::min(budget, static_cast<double>(in.physical));
    }
    const double headroom = std::max(0.0, budget - static_cast<double>(in.footprint));
    const double room = headroom - budget * reserveFraction;

    const double current = static_cast<double>(in.currentLimit);
    const double step = current * kStepFraction;
    double grant = std::min(step, room);
    if (grant < 1 || grant < step * kMinimumGrantOfStep) {
        return in.currentLimit;
    }
    // A grant the ceiling cuts short is still worth taking: it is the last one.
    if (in.ceiling > 0) {
        if (in.ceiling <= in.currentLimit) {
            return in.currentLimit;
        }
        grant = std::min(grant, static_cast<double>(in.ceiling - in.currentLimit));
    }
    return in.currentLimit + static_cast<size_t>(grant);
}

}  // namespace tns::heap_growth

#endif  // HEAPGROWTHPOLICY_H_
