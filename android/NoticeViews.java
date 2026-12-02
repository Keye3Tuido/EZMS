package site.keye3tuido.ezms;

import android.content.Context;
import android.content.res.ColorStateList;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.view.Gravity;
import android.view.View;
import android.view.ViewTreeObserver;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

// 页面外层的原生视图：底部更新提示卡片及其进出动画，以及加载失败时的错误页。
final class NoticeViews {
    private static final long NOTICE_FADE_MS = 180;
    private static final long NOTICE_MOVE_MS = 200;
    private final Context context;

    NoticeViews(Context context) {
        this.context = context;
    }

    static final class ErrorPanel {
        final View view;
        final TextView title;
        final TextView message;

        ErrorPanel(View view, TextView title, TextView message) {
            this.view = view;
            this.title = title;
            this.message = message;
        }
    }

    int dp(int value) {
        return Math.round(value * context.getResources().getDisplayMetrics().density);
    }

    GradientDrawable roundedBackground(int color, int radius) {
        GradientDrawable background = new GradientDrawable();
        background.setColor(color);
        background.setCornerRadius(dp(radius));
        return background;
    }

    LinearLayout createUpdateNotice(String message) {
        LinearLayout notice = new LinearLayout(context);
        notice.setOrientation(LinearLayout.VERTICAL);
        notice.setPadding(dp(14), dp(10), dp(6), 0);
        GradientDrawable background = roundedBackground(Color.WHITE, 12);
        background.setStroke(dp(1), 0xffc6dbef);
        notice.setBackground(background);
        notice.setAccessibilityLiveRegion(View.ACCESSIBILITY_LIVE_REGION_POLITE);

        TextView label = new TextView(context);
        label.setText(message);
        label.setTextColor(0xff172b44);
        label.setTextSize(14);
        label.setTypeface(null, Typeface.BOLD);
        label.setMaxWidth(dp(232));
        notice.addView(label);
        return notice;
    }

    LinearLayout addNoticeButtons(LinearLayout notice) {
        LinearLayout buttons = new LinearLayout(context);
        buttons.setGravity(Gravity.END);
        notice.addView(buttons, new LinearLayout.LayoutParams(-1, -2));
        return buttons;
    }

    Button createNoticeButton(String label, int color, View.OnClickListener onClick) {
        Button button = new Button(context, null, android.R.attr.borderlessButtonStyle);
        button.setText(label);
        button.setTextColor(color);
        button.setTextSize(16);
        button.setTypeface(null, Typeface.BOLD);
        button.setMinWidth(dp(56));
        button.setMinHeight(dp(48));
        button.setOnClickListener(onClick);
        return button;
    }

    void setNoticeVisible(LinearLayout notices, View notice, boolean visible) {
        if (visible == (notice.getParent() == notices)) return;
        if (!visible) {
            for (int i = 0; i < notices.getChildCount(); i++) {
                View remaining = notices.getChildAt(i);
                if (remaining != notice && remaining.isLaidOut()) animateNoticeReflow(notices, remaining);
            }
            notice.animate().cancel();
            notices.removeView(notice);
            notice.setTranslationY(0f);
            return;
        }

        LinearLayout.LayoutParams layout = new LinearLayout.LayoutParams(-2, -2);
        layout.topMargin = dp(8);
        // The bottom edge is anchored, so inserting above the existing cards preserves their position.
        notice.setAlpha(0f);
        notices.addView(notice, 0, layout);
        notice.animate().alpha(1f).setDuration(NOTICE_FADE_MS).start();
    }

    private void animateNoticeReflow(LinearLayout notices, View notice) {
        // The bottom-anchored stack can move as a whole when it shrinks. Compare window positions.
        int[] before = new int[2];
        notice.getLocationInWindow(before);
        notices.getViewTreeObserver().addOnPreDrawListener(new ViewTreeObserver.OnPreDrawListener() {
            @Override
            public boolean onPreDraw() {
                notices.getViewTreeObserver().removeOnPreDrawListener(this);
                if (notice.getParent() != notices) return true;
                int[] after = new int[2];
                notice.getLocationInWindow(after);
                if (after[1] != before[1]) {
                    notice.setTranslationY(notice.getTranslationY() + before[1] - after[1]);
                    notice.animate().translationY(0f).setDuration(NOTICE_MOVE_MS).start();
                }
                return true;
            }
        });
    }

    ErrorPanel createErrorView(View.OnClickListener retry) {
        ScrollView scroll = new ScrollView(context);
        scroll.setFillViewport(true);
        scroll.setBackgroundColor(Color.WHITE);
        scroll.setVisibility(View.GONE);

        LinearLayout panel = new LinearLayout(context);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setGravity(Gravity.CENTER);
        panel.setPadding(dp(24), dp(24), dp(24), dp(24));
        scroll.addView(panel, new ScrollView.LayoutParams(-1, -2));

        TextView statusTitle = new TextView(context);
        statusTitle.setGravity(Gravity.CENTER);
        statusTitle.setAccessibilityHeading(true);
        statusTitle.setTextColor(Color.rgb(17, 24, 39));
        statusTitle.setTextSize(32);
        statusTitle.setTypeface(null, Typeface.BOLD);
        panel.addView(statusTitle);

        TextView statusMessage = new TextView(context);
        statusMessage.setGravity(Gravity.CENTER);
        statusMessage.setMaxWidth(dp(360));
        statusMessage.setTextColor(Color.rgb(55, 65, 81));
        statusMessage.setTextSize(18);
        LinearLayout.LayoutParams messageLayout = new LinearLayout.LayoutParams(-2, -2);
        messageLayout.topMargin = dp(10);
        panel.addView(statusMessage, messageLayout);

        Button retryButton = new Button(context);
        retryButton.setText("重试");
        retryButton.setTextSize(20);
        retryButton.setTypeface(null, Typeface.BOLD);
        retryButton.setTextColor(Color.WHITE);
        retryButton.setMinHeight(dp(56));
        retryButton.setPadding(dp(24), dp(12), dp(24), dp(12));
        GradientDrawable buttonShape = roundedBackground(Color.rgb(29, 78, 216), 12);
        retryButton.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33ffffff), buttonShape, null));
        retryButton.setOnClickListener(retry);
        LinearLayout.LayoutParams buttonLayout = new LinearLayout.LayoutParams(dp(192), -2);
        buttonLayout.topMargin = dp(24);
        panel.addView(retryButton, buttonLayout);
        return new ErrorPanel(scroll, statusTitle, statusMessage);
    }
}
