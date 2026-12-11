package local.lof.writer

import android.graphics.Color
import android.text.SpannableString
import android.text.Spanned
import android.text.style.BackgroundColorSpan
import android.text.style.UnderlineSpan
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputConnectionWrapper

// 키보드가 조합 중인 글에 WebView가 긋는 밑줄을 없앤다.
// WebView는 조합 글에 꾸밈 정보가 없으면 밑줄을 긋고, 배경색 꾸밈이 있으면 밑줄 없이 그 배경색만 칠한다.
// 그래서 조합 글에 투명한 배경색 꾸밈을 달아 넘긴다. 글 내용과 조합 범위는 바꾸지 않는다.
class PlainCompositionInputConnection private constructor(target: InputConnection) :
  InputConnectionWrapper(target, true) {

  override fun setComposingText(text: CharSequence?, newCursorPosition: Int): Boolean =
    super.setComposingText(plain(text), newCursorPosition)

  companion object {
    @JvmStatic
    fun wrap(target: InputConnection?): InputConnection? = target?.let { PlainCompositionInputConnection(it) }

    private fun plain(text: CharSequence?): CharSequence? {
      if (text.isNullOrEmpty()) return text
      val styled = SpannableString(text)
      for (span in styled.getSpans(0, styled.length, UnderlineSpan::class.java)) styled.removeSpan(span)
      styled.setSpan(
        BackgroundColorSpan(Color.TRANSPARENT), 0, styled.length,
        Spanned.SPAN_EXCLUSIVE_EXCLUSIVE or Spanned.SPAN_COMPOSING,
      )
      return styled
    }
  }
}
