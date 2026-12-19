#include <unity.h>
#include "control/stability_window.h"
void test_stable_duration(){StabilityConfig c{};c.window_samples=5;c.min_stable_duration_ms=2000;c.max_range_percent=0.05F;c.max_stddev_percent=0.02F;c.max_abs_slope_percent_per_s=0.01F;StabilityWindow w;w.configure(c);StabilityMetrics m{};for(int i=0;i<8;++i)m=w.add(1.0F+(i%2)*0.001F,i*1000);TEST_ASSERT_TRUE(m.full);TEST_ASSERT_TRUE(m.stable);}
void test_unstable_range(){StabilityConfig c{};c.window_samples=5;c.min_stable_duration_ms=0;c.max_range_percent=0.05F;StabilityWindow w;w.configure(c);w.add(1.0F,0);w.add(1.1F,1000);w.add(1.0F,2000);w.add(1.1F,3000);auto m=w.add(1.0F,4000);TEST_ASSERT_FALSE(m.stable);TEST_ASSERT_GREATER_THAN_FLOAT(0.05F,m.range);}
int main(){UNITY_BEGIN();RUN_TEST(test_stable_duration);RUN_TEST(test_unstable_range);return UNITY_END();}
